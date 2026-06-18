from fastapi import APIRouter, HTTPException
from typing import Dict, Any, Optional
import scanpy as sc
import math
import numpy as np
import re

from app.services.project_service import project_service
from app.core.plots.embedding import create_embedding_plot
from app.core.plots.qc import create_qc_violin_plot, create_qc_scatter_plot
from app.core.plots.pca import create_pca_variance_plot, create_pca_scatter_plot
from app.core.plots.simple_plots import create_barplot, create_dotplot, create_violin_plot, create_comparison_dotplot, create_gene_barplot
from app.core.analysis.qc import resolve_mt_prefix
from app.services.settings_service import settings_service
from app.utils.file_handlers import read_adata, get_adata_path

router = APIRouter()

SAMPLE_FILTER_HINTS = ("sample", "batch")


def _has_sample_categorical_filter(filters: Optional[Dict[str, Any]]) -> bool:
    if not filters:
        return False
    categorical = filters.get("categorical", {}) or {}
    for key, values in categorical.items():
        if not values:
            continue
        key_norm = str(key).strip().lower()
        if any(hint in key_norm for hint in SAMPLE_FILTER_HINTS):
            return True
    return False


def sanitize_for_json(value: Any):
    """Recursively replace NaN/Inf with None for JSON compliance."""
    if isinstance(value, dict):
        return {k: sanitize_for_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [sanitize_for_json(v) for v in value]
    if isinstance(value, tuple):
        return [sanitize_for_json(v) for v in value]
    if isinstance(value, np.ndarray):
        return sanitize_for_json(value.tolist())
    if isinstance(value, np.floating):
        f = float(value)
        return f if math.isfinite(f) else None
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return value


@router.get("/{project_id}/search-genes")
async def search_genes(project_id: str, q: str = "", limit: int = 20):
    """Search gene names for autocomplete"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")
    
    adata = read_adata(str(adata_path), backed='r')
    
    if not q:
        return {"genes": adata.var_names[:limit].tolist()}

    q_lower = q.lower()
    matches = [g for g in adata.var_names if q_lower in g.lower()]
    # Sort: exact prefix matches first, then contains
    matches.sort(key=lambda g: (0 if g.lower().startswith(q_lower) else 1, g.lower()))
    return {"genes": matches[:limit]}


@router.get("/{project_id}/genes/regex-preview")
async def preview_genes_by_regex(
    project_id: str,
    pattern: str,
    mode: str = "exclude",
    ignore_case: bool = True,
    limit: int = 20,
):
    """Preview genes matched by regex for QC filtering UI."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")

    pattern = str(pattern or "").strip()
    if not pattern:
        return {
            "pattern": pattern,
            "mode": mode,
            "ignore_case": ignore_case,
            "matched_count": 0,
            "kept_count": 0,
            "total_genes": 0,
            "genes": [],
        }

    flags = re.IGNORECASE if ignore_case else 0
    try:
        rgx = re.compile(pattern, flags)
    except re.error as e:
        raise HTTPException(status_code=400, detail=f"Invalid gene regex: {e}")

    adata = read_adata(str(adata_path), backed='r')
    var_names = [str(g) for g in adata.var_names]
    matched = [g for g in var_names if rgx.search(g)]
    total = len(var_names)
    matched_count = len(matched)
    kept_count = matched_count if str(mode).lower() == "include" else (total - matched_count)
    limit = max(1, min(int(limit or 20), 200))

    return {
        "pattern": pattern,
        "mode": mode,
        "ignore_case": ignore_case,
        "matched_count": matched_count,
        "kept_count": kept_count,
        "total_genes": total,
        "genes": matched[:limit],
    }

def downsample_for_plotting(adata: sc.AnnData, params: Dict[str, Any], max_points: int = 10000):
    """
    Downsample AnnData strictly for plotting (10k limit).
    Returns (downsampled_adata, updated_params, total_cells, plotted_cells)
    """
    total_cells = adata.n_obs
    if total_cells <= max_points:
        return adata, params, total_cells, total_cells
    
    import numpy as np
    # Use deterministic seed for consistent downsampling within a project
    # We can use a hash of the project_id or just a fixed number if acceptable
    np.random.seed(42)
    print(f"Plotting-only downsample: {total_cells} -> {max_points}")
    indices = np.random.choice(total_cells, max_points, replace=False)
    
    # Update mask if it exists in params (used for embedding plots)
    new_params = params.copy()
    if "mask" in params:
        mask = np.array(params["mask"])
        new_params["mask"] = mask[indices].tolist()
        
    # If backed, use to_memory() to load indices into RAM.
    # Otherwise use copy() to create an independent in-memory object.
    adata_downsampled = adata[indices].to_memory() if adata.isbacked else adata[indices].copy()
    
    return adata_downsampled, new_params, total_cells, max_points

@router.post("/{project_id}/plot/{plot_type}")
async def get_plot(project_id: str, plot_type: str, params: Optional[Dict[str, Any]] = None):
    """Generate plot data for frontend"""
    if params is None:
        params = {}
    
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")
    
    adata = read_adata(str(adata_path), backed='r')
    
    # Apply filters if present
    filters = params.get("filters") if params else None
    
    # Check if we should use mask (for embeddings) or subset (for others)
    embedding_key = f"X_{plot_type}"
    if plot_type == "spatial":
        embedding_key = "spatial"
    # PCA special handling: both 'pca' and 'pca_scatter' should use X_pca
    if plot_type == 'pca_scatter':
        embedding_key = 'X_pca'
        
    is_embedding_plot = embedding_key in adata.obsm or plot_type in ["umap", "tsne", "pca", "pca_scatter", "spatial"]
    
    # Spatial + sample-filter special behavior:
    # subset first and draw only selected sample(s), no gray background from other samples.
    force_subset_for_spatial_sample = (
        plot_type == "spatial" and _has_sample_categorical_filter(filters)
    )

    if filters:
        from app.utils.subset import apply_subset, get_subset_mask
        
        if is_embedding_plot and not force_subset_for_spatial_sample:
             # For embedding plots, we want to show filtered cells as gray background
             mask = get_subset_mask(adata, filters)
             params["mask"] = mask
        else:
             # For other plots (bar, violin, etc), we just filter the data
             adata = apply_subset(adata, filters)
             if adata.isbacked:
                 # Pulled filtered subset into memory to allow subsequent gene/downsample indexing
                 adata = adata.to_memory()
             
    # Default counts
    total_cells = adata.n_obs
    plotted_cells = adata.n_obs

    # Downsample for heavy plots (10k limit), including QC views
    max_points = settings_service.get_settings().plot_max_points
    downsample_plots = ["qc_violin", "qc_scatter", "pca_scatter"]
    if plot_type in downsample_plots or is_embedding_plot:
        adata, params, total_cells, plotted_cells = downsample_for_plotting(adata, params, max_points=max_points)

    # Recompute QC metrics for plotting so mt_prefix edits are reflected immediately.
    if plot_type in ["qc_violin", "qc_scatter"]:
        mt_prefix = resolve_mt_prefix(adata, params.get("mt_prefix", "MT-"))
        adata.var_names_make_unique()
        adata.var["mt"] = adata.var_names.str.startswith(mt_prefix)
        sc.pp.calculate_qc_metrics(adata, qc_vars=["mt"], percent_top=None, log1p=False, inplace=True)
        
    # Generate plot based on type
    if embedding_key in adata.obsm:
        # Normalize type for embedding plot logic (e.g., pca_scatter -> pca)
        embedding_type = "pca" if plot_type == "pca_scatter" else ("spatial" if plot_type == "spatial" else plot_type)
        plot_data = create_embedding_plot(adata, embedding_type, params)
    elif plot_type == "qc_violin":
        plot_data = create_qc_violin_plot(adata)
    elif plot_type == "qc_scatter":
        plot_data = create_qc_scatter_plot(adata)
    elif plot_type == "pca_variance":
        plot_data = create_pca_variance_plot(adata)
    elif plot_type == "pca_scatter":
        plot_data = create_pca_scatter_plot(adata, params)
    elif plot_type == "barplot":
        plot_data = create_barplot(adata, params)
    elif plot_type == "gene_barplot":
        plot_data = create_gene_barplot(adata, params)
    elif plot_type == "dotplot":
        plot_data = create_dotplot(adata, params)
    elif plot_type == "comparison_dotplot":
        plot_data = create_comparison_dotplot(adata, params)
    elif plot_type == "violin":
        plot_data = create_violin_plot(adata, params)
    else:
        raise HTTPException(status_code=400, detail=f"Unknown plot type: {plot_type}")
    
    # Add metadata
    plot_data["total_cells"] = total_cells
    plot_data["plotted_cells"] = plotted_cells
    plot_data["downsampled"] = plotted_cells < total_cells

    return sanitize_for_json(plot_data)

@router.get("/{project_id}/explorer-data")
async def get_explorer_data(project_id: str):
    """Get downsampled coordinates and metadata for frontend filtering"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")
    
    adata = read_adata(str(adata_path), backed='r')
    
    # 1. Downsample to configured max cells if needed
    total_cells = adata.n_obs
    max_points = settings_service.get_settings().explorer_max_points
    
    import numpy as np
    if total_cells > max_points:
        indices = np.random.choice(total_cells, max_points, replace=False)
        adata_plot = adata[indices].to_memory() if adata.isbacked else adata[indices].copy()
    else:
        adata_plot = adata.to_memory() if adata.isbacked else adata.copy()
        
    # 2. Extract embeddings
    embeddings = {}
    for key in adata_plot.obsm_keys():
        if key.startswith("X_"):
            embedding_name = key[2:].lower()
            embeddings[embedding_name] = adata_plot.obsm[key][:, :2].tolist()
        elif key == "spatial":
            emb = adata_plot.obsm[key]
            if len(emb.shape) == 2 and emb.shape[1] >= 2:
                embeddings["spatial"] = emb[:, :2].tolist()
             
    # 3. Extract metadata (obs)
    # Convert categorical to string for JSON serialization
    obs_df = adata_plot.obs.copy()
    for col in obs_df.columns:
        if hasattr(obs_df[col], "cat"):
            obs_df[col] = obs_df[col].astype(str)
            
    payload = {
        "embeddings": embeddings,
        "obs": obs_df.to_dict(orient="list"),
        "total_cells": total_cells,
        "plotted_cells": adata_plot.n_obs
    }
    return sanitize_for_json(payload)
