from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any, Literal
from datetime import datetime
from enum import Enum

class ProjectStatus(str, Enum):
    CREATED = "created"
    UPLOADED = "uploaded"
    METADATA = "metadata"
    QC = "qc"
    NORMALIZED = "normalized"
    PCA = "pca"
    NEIGHBORS = "neighbors"
    UMAP = "umap"
    COMPLETED = "completed"

class Project(BaseModel):
    id: str
    name: str
    created_at: datetime
    updated_at: datetime
    data_path: Optional[str] = None
    n_cells: int = 0
    n_genes: int = 0
    status: ProjectStatus = ProjectStatus.CREATED
    current_step: int = 0
    analysis_history: List[Dict[str, Any]] = Field(default_factory=list)
    obs_keys: Optional[List[str]] = None  # Available observation column names
    species: Optional[str] = None  # Cached species label for dashboard/wizard
    source_paths: Optional[List[str]] = None  # Original source path(s)
    source_meta: Optional[Dict[str, Any]] = None  # Source provenance metadata
    # Batch tracking for merged projects
    batch_key: Optional[str] = None  # Name of obs column containing batch info
    source_projects: Optional[List[str]] = None  # IDs of source projects if merged
    merge_params: Optional[Dict[str, Any]] = None  # Parameters used for merging
    modality: Literal["single_cell", "spatial"] = "single_cell"
    spatial_platform: Optional[str] = None
    has_spatial_coords: bool = False
    spatial_coord_key: Optional[str] = "spatial"
    
    class Config:
        from_attributes = True

class ProjectCreate(BaseModel):
    name: str

class ProjectResponse(BaseModel):
    project: Project
    message: Optional[str] = None

class AnalysisParams(BaseModel):
    params: Dict[str, Any] = Field(default_factory=dict)

class PlotRequest(BaseModel):
    plot_type: str
    params: Dict[str, Any] = Field(default_factory=dict)

class PlotResponse(BaseModel):
    data: List[Dict[str, Any]]
    layout: Dict[str, Any]

class ExportRequest(BaseModel):
    format: str = "python"  # python, notebook
    steps: Optional[List[str]] = None

class ExportResponse(BaseModel):
    code: str
    filename: str

class SubsetRequest(BaseModel):
    name: str
    filters: Dict[str, Any] = Field(default_factory=dict)
    preserve_state: bool = False

class MergeRequest(BaseModel):
    project_ids: List[str]
    name: str
    batch_key: str = "batch"
    join: str = "inner"  # 'inner' for intersection, 'outer' for union of genes
