from fastapi import APIRouter, HTTPException
from typing import Dict, Any, List, Optional
import scanpy as sc
from pathlib import Path

from app.services.project_service import project_service, DATA_DIR
from app.utils.file_handlers import read_adata, get_adata_path

router = APIRouter()

@router.get("/{project_id}/check-data")
async def check_project_data(project_id: str):
    """Check what data/analysis is available in the project"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    
    result = {
        "has_data": adata_path is not None and adata_path.exists(),
        "n_cells": project.n_cells,
        "n_genes": project.n_genes,
        "status": project.status,
        "modality": getattr(project, "modality", "single_cell"),
        "spatial_platform": getattr(project, "spatial_platform", None),
        "has_spatial_coords": False,
        "available_embeddings": [],
        "available_obs_columns": [],
        "available_layers": [],
        "analysis_complete": False
    }
    
    if not adata_path or not adata_path.exists():
        return result
    
    try:
        adata = read_adata(str(adata_path), backed='r')
        
        # Check available embeddings
        embeddings = []
        for key in adata.obsm.keys():
            if key.startswith('X_'):
                embeddings.append(key[2:])  # Remove 'X_' prefix
        spatial_in_obsm = "spatial" in adata.obsm and len(adata.obsm["spatial"].shape) == 2 and adata.obsm["spatial"].shape[1] == 2
        result["has_spatial_coords"] = bool(spatial_in_obsm)
        if spatial_in_obsm and "spatial" not in embeddings:
            embeddings.append("spatial")
        result["available_embeddings"] = embeddings
        
        # Check obs columns (for coloring and filtering)
        obs_cols = []
        for col in adata.obs.columns:
            dtype = str(adata.obs[col].dtype)
            is_numeric = dtype.startswith('int') or dtype.startswith('float')
            obs_cols.append({
                "name": col,
                "dtype": dtype,
                "is_numeric": is_numeric
            })
        result["available_obs_columns"] = obs_cols
        
        # Check layers
        result["available_layers"] = list(adata.layers.keys())
        
        # Check if analysis is complete (has UMAP and clustering)
        has_umap = "X_umap" in adata.obsm
        has_clustering = "leiden" in adata.obs.columns or "louvain" in adata.obs.columns
        result["analysis_complete"] = has_umap and has_clustering
        
        # Update cell/gene counts from actual data
        result["n_cells"] = adata.n_obs
        result["n_genes"] = adata.n_vars
        
    except Exception as e:
        result["error"] = str(e)
    
    return result

@router.get("/{project_id}/embeddings")
async def get_available_embeddings(project_id: str):
    """Get list of available embeddings for visualization"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        return {"embeddings": []}
    
    try:
        adata = read_adata(str(adata_path), backed='r')
        embeddings = []
        for key in adata.obsm.keys():
            if key.startswith('X_'):
                dim = adata.obsm[key].shape[1]
                embeddings.append({
                    "name": key[2:],  # Remove 'X_' prefix
                    "key": key,
                    "dimensions": dim
                })
            elif key == "spatial" and len(adata.obsm[key].shape) == 2 and adata.obsm[key].shape[1] >= 2:
                embeddings.append({
                    "name": "spatial",
                    "key": "spatial",
                    "dimensions": int(adata.obsm[key].shape[1]),
                })
        return {"embeddings": embeddings}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{project_id}/obs-columns")
async def get_obs_columns(project_id: str):
    """Get available obs columns for coloring"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        return {"columns": []}
    
    try:
        adata = read_adata(str(adata_path), backed='r')
        columns = []
        for col in adata.obs.columns:
            dtype = str(adata.obs[col].dtype)
            is_numeric = dtype.startswith('int') or dtype.startswith('float')
            columns.append({
                "name": col,
                "dtype": dtype,
                "is_numeric": is_numeric
            })
        return {"columns": columns}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{project_id}/column/{column_name}/values")
async def get_column_values(project_id: str, column_name: str):
    """Get unique values for a specific observation column"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        return {"values": []}

    try:
        adata = read_adata(str(adata_path), backed='r')
        if column_name not in adata.obs.columns:
            raise HTTPException(status_code=404, detail=f"Column {column_name} not found")
            
        # Get unique values, convert to string, sort
        # Handle categoricals efficiently
        if adata.obs[column_name].dtype.name == 'category':
             values = adata.obs[column_name].cat.categories.tolist()
        else:
             values = adata.obs[column_name].unique().tolist()
             
        values = sorted([str(v) for v in values if str(v).lower() not in ['nan', 'none']])
        
        return {"values": values}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
