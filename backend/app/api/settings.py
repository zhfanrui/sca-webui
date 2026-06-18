from fastapi import APIRouter

from app.models.settings import GlobalSettings
from app.services.settings_service import settings_service

router = APIRouter()


@router.get("", response_model=GlobalSettings)
async def get_global_settings():
    return settings_service.get_settings()


@router.put("", response_model=GlobalSettings)
async def update_global_settings(settings: GlobalSettings):
    return settings_service.save_settings(settings)
