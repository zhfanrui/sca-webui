from fastapi import APIRouter, HTTPException
from typing import Dict, Any, Optional
import scanpy as sc
import anndata as ad
import pandas as pd
from pathlib import Path
from datetime import datetime

from app.services.project_service import project_service, DATA_DIR
from app.models.project import ProjectStatus
from app.core.analysis.qc import run_qc, resolve_mt_prefix
from app.core.analysis.normalize import run_normalization
from app.core.analysis.pca import run_pca
from app.core.analysis.neighbors import run_neighbors_graph
from app.core.analysis.umap import run_umap_clustering
from app.core.analysis.annotate import run_annotation
from app.utils.file_handlers import read_adata, get_adata_path, get_source_paths
from app.utils.species import detect_species

router = APIRouter()

def _history_timestamp() -> str:
    """Return an append-time timestamp for analysis history entries."""
    return datetime.now().isoformat()


def _safe_assign_obs_value(adata: ad.AnnData, mask, field: str, value: str) -> None:
    """Assign value to adata.obs[field] safely, including categorical columns."""
    if field not in adata.obs.columns:
        adata.obs[field] = ""

    series = adata.obs[field]
    if pd.api.types.is_categorical_dtype(series):
        sval = str(value)
        if sval not in series.cat.categories:
            adata.obs[field] = series.cat.add_categories([sval])
    adata.obs.loc[mask, field] = str(value)

def apply_metadata_updates(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Apply metadata updates with two compatible modes.
    1) updates: {column: {old: new}}
    2) assignments: {source_id: {target_field: value}}, with source_column
    """
    if not isinstance(params, dict):
        return adata

    # Legacy mode: per-column remap
    updates = params.get("updates", {})
    if isinstance(updates, dict):
        for column, mapping in updates.items():
            if column not in adata.obs.columns or not isinstance(mapping, dict):
                continue
            map_str = {str(k): str(v) for k, v in mapping.items()}
            series = adata.obs[column].astype(str)
            adata.obs[column] = series.map(lambda v: map_str.get(str(v), str(v)))

    # New mode: source id -> arbitrary target fields
    source_column = str(params.get("source_column", "")).strip()
    assignments = params.get("assignments", {})
    source_series = None
    if source_column == "barcode":
        source_series = pd.Series(adata.obs_names.astype(str), index=adata.obs.index)
    elif source_column and source_column in adata.obs.columns:
        source_series = adata.obs[source_column].astype(str).copy()

    if source_series is not None and isinstance(assignments, dict):
        target_fields = set()
        for _, row in assignments.items():
            if isinstance(row, dict):
                target_fields.update([str(k) for k in row.keys()])

        for field in target_fields:
            if field not in adata.obs.columns:
                adata.obs[field] = ""

        for source_id, row in assignments.items():
            if not isinstance(row, dict):
                continue
            sid = str(source_id)
            mask = source_series == sid
            if not mask.any():
                continue
            for field, value in row.items():
                f = str(field)
                if value is None:
                    continue
                _safe_assign_obs_value(adata, mask, f, str(value))
    return adata

def load_adata(project_id: str, project, backed: Optional[str] = 'r') -> ad.AnnData:
    """Load AnnData for project (prioritizes processed)"""
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")
    return read_adata(str(adata_path), backed=backed)

def load_original_adata(project_id: str, project) -> ad.AnnData:
    """Load original raw AnnData for project (bypasses processed)"""
    # 1. Try from project.data_path (usually original path)
    if project.data_path:
        path = Path(project.data_path)
        if path.exists():
            return read_adata(str(path), backed='r')
            
    # 2. Try source paths stored in project metadata
    for source in get_source_paths(project):
        path = Path(source)
        if path.exists():
            return read_adata(str(path), backed='r')
            
    raise HTTPException(status_code=404, detail="Original raw data not found")

def save_adata(project_id: str, adata: ad.AnnData):
    """Save AnnData for project - 总是保存到项目的 data.h5ad"""
    project_dir = DATA_DIR / project_id
    project_dir.mkdir(parents=True, exist_ok=True)
    adata_path = project_dir / "data.h5ad"
    adata.write(adata_path)

def run_previous_steps(project_id: str, project, target_step: str) -> ad.AnnData:
    """Load raw data and re-run all steps before the target_step"""
    # 1. Load raw data
    adata = load_original_adata(project_id, project)
    
    # 2. Sequential steps in order
    steps_order = ["metadata", "qc", "normalize", "pca", "neighbors", "umap", "annotate"]
    
    try:
        target_index = steps_order.index(target_step)
    except ValueError:
        return adata
        
    # Get history for preceding steps
    history = {item["step"]: item["params"] for item in project.analysis_history}
    
    # Run each step before target_step
    for i in range(target_index):
        step_name = steps_order[i]
        params = history.get(step_name)
        
        if not params:
            # If a preceding step is missing from history, we can't fully reconstruct.
            # But maybe only the latest processed file exists.
            # For now, let's assume history is consistent.
            continue

        # Any replayed step mutates AnnData; convert backed object once before replay.
        if adata.isbacked:
            adata = adata.to_memory()
            
        print(f"Re-running preceding step: {step_name}")
        if step_name == "metadata":
            adata = apply_metadata_updates(adata, params)
        elif step_name == "qc":
            adata = run_qc(adata, params)
        elif step_name == "normalize":
            adata = run_normalization(adata, params)
        elif step_name == "pca":
            adata = run_pca(adata, params)
        elif step_name == "neighbors":
            adata = run_neighbors_graph(adata, params)
        elif step_name == "umap":
            adata = run_umap_clustering(adata, params)
            
    return adata

@router.post("/{project_id}/analysis/metadata")
async def analyze_metadata(project_id: str, params: Dict[str, Any]):
    """Apply metadata remapping before QC."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    params_payload = dict(params or {})
    force_from_raw = bool(params_payload.pop("force_from_raw", False))

    if force_from_raw:
        adata = load_original_adata(project_id, project)
    else:
        adata = load_adata(project_id, project)
    if adata.isbacked:
        adata = adata.to_memory()
    adata = apply_metadata_updates(adata, params_payload)
    save_adata(project_id, adata)

    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detect_species(adata)
    project.status = ProjectStatus.METADATA

    project.analysis_history = [h for h in project.analysis_history if h["step"] != "metadata"]
    project.analysis_history.append({
        "step": "metadata",
        "params": params_payload,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    return project

@router.post("/{project_id}/analysis/qc")
async def analyze_qc(project_id: str, params: Dict[str, Any]):
    """Run QC and preprocessing"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Use metadata-updated processed data if available; otherwise start from raw.
    if project.status == ProjectStatus.METADATA and (DATA_DIR / project_id / "data.h5ad").exists():
        adata = load_adata(project_id, project)
    else:
        adata = load_original_adata(project_id, project)
        if adata.isbacked:
            adata = adata.to_memory()
        # Re-apply metadata history when running from raw data.
        metadata_params = next((h.get("params") for h in project.analysis_history if h.get("step") == "metadata"), None)
        if metadata_params:
            adata = apply_metadata_updates(adata, metadata_params)
    if adata.isbacked:
        adata = adata.to_memory()
    # Detect species first so QC always runs with an up-to-date species context.
    detected_species = detect_species(adata)
    project.species = detected_species
    
    if params.get("skip"):
        # Just calculate metrics but don't filter
        adata.var_names_make_unique()
        mt_prefix = resolve_mt_prefix(adata, params.get("mt_prefix", "MT-"))
        adata.var["mt"] = adata.var_names.str.startswith(mt_prefix)
        sc.pp.calculate_qc_metrics(adata, qc_vars=["mt"], percent_top=None, log1p=False, inplace=True)
    else:
        # Run actual QC filtering
        try:
            adata = run_qc(adata, params)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
    
    # Save result (overwrites data.h5ad)
    save_adata(project_id, adata)
    
    # Update project
    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detected_species
    project.status = ProjectStatus.QC
    
    # Update or append to analysis history
    # Remove existing entry for this step if it exists (for re-runs)
    project.analysis_history = [h for h in project.analysis_history if h["step"] != "qc"]
    project.analysis_history.append({
        "step": "qc",
        "params": params,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    
    return project

@router.post("/{project_id}/analysis/normalize")
async def analyze_normalize(project_id: str, params: Dict[str, Any]):
    """Run normalization"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Try to load existing processed data first to avoid redundant steps
    processed_path = DATA_DIR / project_id / "data.h5ad"
    if processed_path.exists() and project.status in ["qc", "normalized", "pca", "completed"]:
        print(f"Loading processed data for normalization: {processed_path}")
        adata = load_adata(project_id, project)
        if adata.isbacked:
            adata = adata.to_memory()
    else:
        # Load raw data and re-run previous steps (e.g. QC)
        adata = run_previous_steps(project_id, project, "normalize")
    
    # Run normalization
    adata = run_normalization(adata, params)
    
    # Save result
    save_adata(project_id, adata)
    
    # Update project
    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detect_species(adata)
    project.status = ProjectStatus.NORMALIZED
    
    project.analysis_history = [h for h in project.analysis_history if h["step"] != "normalize"]
    project.analysis_history.append({
        "step": "normalize",
        "params": params,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    
    return project

@router.post("/{project_id}/analysis/pca")
async def analyze_pca(project_id: str, params: Dict[str, Any]):
    """Run PCA"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Try to load existing processed data first
    processed_path = DATA_DIR / project_id / "data.h5ad"
    if processed_path.exists() and project.status in ["normalized", "pca", "completed"]:
        print(f"Loading processed data for PCA: {processed_path}")
        adata = load_adata(project_id, project)
        if adata.isbacked:
            adata = adata.to_memory()
    else:
        # Load and re-run previous steps
        adata = run_previous_steps(project_id, project, "pca")
    
    # Run PCA
    adata = run_pca(adata, params)
    
    # Save result
    save_adata(project_id, adata)
    
    # Update project
    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detect_species(adata)
    project.status = ProjectStatus.PCA
    
    project.analysis_history = [h for h in project.analysis_history if h["step"] != "pca"]
    project.analysis_history.append({
        "step": "pca",
        "params": params,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    
    return project

@router.post("/{project_id}/analysis/neighbors")
async def analyze_neighbors(project_id: str, params: Dict[str, Any]):
    """Run KNN graph construction"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    processed_path = DATA_DIR / project_id / "data.h5ad"
    if processed_path.exists() and project.status in ["pca", "neighbors", "umap", "completed"]:
        adata = load_adata(project_id, project)
        if adata.isbacked:
            adata = adata.to_memory()
    else:
        adata = run_previous_steps(project_id, project, "neighbors")

    try:
        adata = run_neighbors_graph(adata, params)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    save_adata(project_id, adata)

    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detect_species(adata)
    project.status = ProjectStatus.NEIGHBORS

    project.analysis_history = [h for h in project.analysis_history if h["step"] != "neighbors"]
    project.analysis_history.append({
        "step": "neighbors",
        "params": params,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)

    return project

@router.post("/{project_id}/analysis/umap")
async def analyze_umap(project_id: str, params: Dict[str, Any]):
    """Run UMAP and clustering"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Try to load existing processed data first
    processed_path = DATA_DIR / project_id / "data.h5ad"
    if processed_path.exists() and project.status in ["neighbors", "umap", "completed"]:
        print(f"Loading processed data for UMAP (backed): {processed_path}")
        adata = load_adata(project_id, project, backed='r')
        if adata.isbacked:
            adata = adata.to_memory()
    else:
        # Load and re-run previous steps
        adata = run_previous_steps(project_id, project, "umap")
    
    # Run UMAP and clustering
    try:
        adata = run_umap_clustering(adata, params)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    
    # Save result
    save_adata(project_id, adata)
    
    # Update project
    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detect_species(adata)
    project.status = ProjectStatus.UMAP
    
    project.analysis_history = [h for h in project.analysis_history if h["step"] != "umap"]
    project.analysis_history.append({
        "step": "umap",
        "params": params,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    
    return project

@router.post("/{project_id}/analysis/annotate")
async def analyze_annotate(project_id: str, params: Dict[str, Any]):
    """Run cell type annotation"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Try to load existing processed data first
    processed_path = DATA_DIR / project_id / "data.h5ad"
    if processed_path.exists() and project.status in ["umap", "completed"]:
        print(f"Loading processed data for annotation (backed): {processed_path}")
        adata = load_adata(project_id, project, backed='r')
        if adata.isbacked:
            adata = adata.to_memory()
    else:
        # Load and re-run previous steps
        adata = run_previous_steps(project_id, project, "annotate")
    
    # Run annotation
    try:
        adata = run_annotation(adata, params)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    
    # Save result
    save_adata(project_id, adata)
    
    # Update project
    project.n_cells = adata.n_obs
    project.n_genes = adata.n_vars
    project.obs_keys = [str(c) for c in adata.obs.columns]
    project.species = detect_species(adata)
    project.status = ProjectStatus.COMPLETED # We can keep it as completed, or use "annotated"
    # Actually, the Wizard expects "completed" to mean the end of the pipeline.
    # If we add a new step, we might want to change the flow.
    # Let's see how Wizard.tsx handles 'completed'.
    # if currentProject.status === 'completed' return 4 (last index of 0-4)
    # If we add a 5th step (index 5), level 'completed' should be index 5.
    
    project.analysis_history = [h for h in project.analysis_history if h["step"] != "annotate"]
    project.analysis_history.append({
        "step": "annotate",
        "params": params,
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    
    return project


@router.post("/{project_id}/analysis/cluster-filter")
async def apply_cluster_filter(project_id: str, params: Dict[str, Any]):
    """Record cluster filter preference for UI-only filtering (does not modify AnnData)."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    source_column = str(params.get("source_column", "leiden"))
    min_cluster_cells = int(params.get("min_cluster_cells", 0) or 0)
    if min_cluster_cells < 0:
        raise HTTPException(status_code=400, detail="min_cluster_cells must be >= 0")

    project.analysis_history = [h for h in project.analysis_history if h["step"] != "cluster-filter"]
    project.analysis_history.append({
        "step": "cluster-filter",
        "params": {
            "source_column": source_column,
            "min_cluster_cells": min_cluster_cells,
        },
        "timestamp": _history_timestamp()
    })
    project = project_service.update_project(project)
    return project
