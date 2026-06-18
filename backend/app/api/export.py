from fastapi import APIRouter, HTTPException
from typing import Dict, Any, List, Optional

from app.services.project_service import project_service, DATA_DIR
from app.core.export.code_export import generate_python_script, generate_notebook
from app.core.export.config_export import generate_workflow_config

router = APIRouter()

@router.get("/{project_id}/export/config")
async def export_config(project_id: str):
    """Export workflow configuration"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    config = generate_workflow_config(project)
    
    return {
        "config": config,
        "filename": f"{project.name}_config.yaml"
    }

@router.post("/{project_id}/export/code")
async def export_code(project_id: str, request: Dict[str, Any]):
    """Export analysis code"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    format_type = request.get("format", "python")
    steps = request.get("steps")
    
    if format_type == "python":
        code = generate_python_script(project, steps)
        filename = f"{project.name}_analysis.py"
    elif format_type == "notebook":
        code = generate_notebook(project, steps)
        filename = f"{project.name}_analysis.ipynb"
    else:
        raise HTTPException(status_code=400, detail=f"Unknown format: {format_type}")
    
    return {
        "code": code,
        "filename": filename
    }
