from typing import List, Optional
from app.models.project import Project
import yaml

def generate_workflow_config(project: Project) -> str:
    """Generate workflow configuration YAML"""
    config = {
        "version": "1.0",
        "project_name": project.name,
        "created_at": project.created_at.isoformat() if hasattr(project.created_at, 'isoformat') else str(project.created_at),
        "data": {
            "file_path": project.data_path or "",
            "format": "h5ad",
            "n_cells": project.n_cells,
            "n_genes": project.n_genes
        },
        "pipeline": project.analysis_history,
        "visualization": {
            "default_embedding": "umap",
            "color_by": "leiden",
            "palette": "tab20"
        }
    }
    
    return yaml.dump(config, default_flow_style=False, sort_keys=False)
