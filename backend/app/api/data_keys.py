from fastapi import APIRouter, HTTPException, Query
from typing import Dict, Any, List, Optional
import scanpy as sc
from pathlib import Path
import pandas as pd

from app.services.project_service import project_service, DATA_DIR
from app.utils.file_handlers import read_adata, get_adata_path

router = APIRouter()
BARCODE_COLUMN_ALIAS = "barcode"

def get_adata_keys(adata: sc.AnnData) -> Dict[str, Any]:
    """Extract all keys from AnnData object - simplified version"""
    
    # Convert all values to simple JSON-serializable types
    obsm_keys = []
    obsm_details = {}
    for k in adata.obsm.keys():
        obsm_keys.append(str(k))
        shape = adata.obsm[k].shape
        obsm_details[str(k)] = [int(shape[0]), int(shape[1])]
    
    varm_keys = []
    varm_details = {}
    for k in adata.varm.keys():
        varm_keys.append(str(k))
        shape = adata.varm[k].shape
        varm_details[str(k)] = [int(shape[0]), int(shape[1])]
    
    keys = {
        "obs": {
            "columns": [str(c) for c in adata.obs.columns],
            "n_rows": int(adata.n_obs)
        },
        "var": {
            "columns": [str(c) for c in adata.var.columns],
            "n_rows": int(adata.n_vars)
        },
        "obsm": {
            "keys": obsm_keys,
            "details": obsm_details
        },
        "varm": {
            "keys": varm_keys,
            "details": varm_details
        },
        "layers": {
            "keys": [str(k) for k in adata.layers.keys()]
        },
        "uns": {
            "keys": [str(k) for k in adata.uns.keys()]
        },
        "obsp": {
            "keys": [str(k) for k in (adata.obsp.keys() if hasattr(adata, 'obsp') else [])]
        },
        "varp": {
            "keys": [str(k) for k in (adata.varp.keys() if hasattr(adata, 'varp') else [])]
        },
        "shape": {
            "n_obs": int(adata.n_obs),
            "n_vars": int(adata.n_vars)
        }
    }
    return keys

@router.get("/{project_id}/data-keys")
async def get_project_data_keys(project_id: str):
    """Get all keys from project's AnnData"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path:
        raise HTTPException(status_code=404, detail="Data not found")
    
    try:
        adata = read_adata(str(adata_path), backed='r')
        keys = get_adata_keys(adata)
        return keys
    except Exception as e:
        import traceback
        print(f"Error in get_project_data_keys: {str(e)}")
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"Error reading data: {str(e)}")

@router.get("/{project_id}/obs-values/{column}")
async def get_obs_values(project_id: str, column: str, limit: Optional[int] = Query(None, ge=1, le=50000)):
    """Get unique values for a categorical column in obs"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path:
        raise HTTPException(status_code=404, detail="Data not found")
    
    try:
        adata = read_adata(str(adata_path), backed='r')
        if column == BARCODE_COLUMN_ALIAS:
            vals = [str(v) for v in adata.obs_names.astype(str).tolist()]
            if limit is not None:
                vals = vals[:limit]
            return {"values": vals, "annotations": {}, "counts": {}}
        if column not in adata.obs.columns:
            raise HTTPException(status_code=400, detail=f"Column {column} not found in obs")
        
        # Check if it's categorical-like
        import pandas as pd
        if not pd.api.types.is_categorical_dtype(adata.obs[column]) and \
           not pd.api.types.is_object_dtype(adata.obs[column]):
               # Try to convert to string/categorical for unique values
               vals = adata.obs[column].astype(str).unique().tolist()
        else:
            vals = adata.obs[column].unique().tolist()
            
        # Ensure they are strings and sorted
        vals = sorted([str(v) for v in vals])
        counts: Dict[str, int] = {}
        try:
            vc = adata.obs[column].astype(str).value_counts()
            counts = {str(k): int(v) for k, v in vc.items()}
        except Exception:
            counts = {}
        
        # If column is 'leiden', try to find existing annotations for these clusters
        annotations = {}
        if column == 'leiden':
            # Priority list for existing annotation columns
            label_cols = ['cell_type', 'celltype', 'manual_annotation', 'prediction', 'majority_voting']
            # Find first available column
            target_label_col = next((c for c in label_cols if c in adata.obs.columns), None)
            
            if target_label_col:
                # Calculate majority vote for each cluster
                for cluster in vals:
                    cluster_cells = adata.obs[adata.obs[column].astype(str) == cluster]
                    if not cluster_cells.empty:
                        # Get most frequent value that is not numerical/index-like
                        label_counts = cluster_cells[target_label_col].value_counts()
                        if not label_counts.empty:
                            most_frequent = str(label_counts.index[0])
                            # Only use it if it's not the same as cluster ID (prevents redundant loops)
                            if most_frequent != cluster:
                                annotations[cluster] = most_frequent
                                
        return {"values": vals, "annotations": annotations, "counts": counts}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/{project_id}/obs-map")
async def get_obs_map(project_id: str, source_column: str, target_column: str):
    """Get source->target mapping from obs columns. Uses majority value per source id."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    adata_path = get_adata_path(project_id, project)
    if not adata_path:
        raise HTTPException(status_code=404, detail="Data not found")

    try:
        adata = read_adata(str(adata_path), backed='r')
        if source_column != BARCODE_COLUMN_ALIAS and source_column not in adata.obs.columns:
            raise HTTPException(status_code=400, detail=f"Column {source_column} not found in obs")
        if target_column != BARCODE_COLUMN_ALIAS and target_column not in adata.obs.columns:
            raise HTTPException(status_code=400, detail=f"Column {target_column} not found in obs")
        df = pd.DataFrame(index=adata.obs_names.astype(str))
        if source_column == BARCODE_COLUMN_ALIAS:
            df[source_column] = df.index.astype(str)
        else:
            df[source_column] = adata.obs[source_column].astype(str).values
        if target_column == BARCODE_COLUMN_ALIAS:
            df[target_column] = df.index.astype(str)
        else:
            df[target_column] = adata.obs[target_column].astype(str).values

        mapping: Dict[str, str] = {}
        for sid, group in df.groupby(source_column):
            values = group[target_column]
            if values.empty:
                continue
            # Majority vote keeps behavior stable when source id has mixed values.
            vc = values.value_counts(dropna=False)
            if vc.empty:
                continue
            mapping[str(sid)] = str(vc.index[0])

        return {
            "source_column": source_column,
            "target_column": target_column,
            "mapping": mapping,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
