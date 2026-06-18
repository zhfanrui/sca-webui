from typing import Dict, Any

from fastapi import APIRouter, HTTPException

from app.services.project_service import project_service
from app.services.display_config_service import display_config_service

router = APIRouter()


@router.get("/{project_id}/display-config")
async def get_project_display_config(project_id: str):
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return display_config_service.get_config(project_id)


@router.put("/{project_id}/display-config")
async def update_project_display_config(project_id: str, payload: Dict[str, Any]):
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return display_config_service.save_config(project_id, payload or {})

