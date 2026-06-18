from pydantic import BaseModel, Field
from typing import List, Optional


class GlobalSettings(BaseModel):
    # File browser settings
    scan_directories: List[str] = Field(default_factory=list)
    default_browse_directory: Optional[str] = None

    # Plot/downsampling defaults
    plot_max_points: int = 10000
    explorer_max_points: int = 10000

    # Annotation defaults
    annotation_marker_top_n_default: int = 30
    annotation_neighbors_default: int = 3

    # Explorer results defaults
    results_table_top_n_default: int = 20
