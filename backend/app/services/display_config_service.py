import json
from pathlib import Path
from typing import Dict, Any

from app.services.project_service import project_service


DEFAULT_DISPLAY_CONFIG: Dict[str, Any] = {
    "base_palette": {
        "categorical": {},
        "continuous": {},
    }
}


class DisplayConfigService:
    def _config_path(self, project_id: str) -> Path:
        project_dir = project_service.get_project_dir(project_id)
        project_dir.mkdir(parents=True, exist_ok=True)
        return project_dir / "display_config.json"

    def get_config(self, project_id: str) -> Dict[str, Any]:
        path = self._config_path(project_id)
        if not path.exists():
            return DEFAULT_DISPLAY_CONFIG.copy()
        try:
            data = json.loads(path.read_text())
        except Exception:
            data = {}
        merged = DEFAULT_DISPLAY_CONFIG.copy()
        merged.update(data if isinstance(data, dict) else {})
        if "base_palette" not in merged or not isinstance(merged["base_palette"], dict):
            merged["base_palette"] = {"categorical": {}, "continuous": {}}
        merged["base_palette"].setdefault("categorical", {})
        merged["base_palette"].setdefault("continuous", {})
        return merged

    def save_config(self, project_id: str, config: Dict[str, Any]) -> Dict[str, Any]:
        normalized = DEFAULT_DISPLAY_CONFIG.copy()
        if isinstance(config, dict):
            normalized.update(config)
        base = normalized.get("base_palette", {})
        if not isinstance(base, dict):
            base = {}
        categorical = base.get("categorical", {})
        continuous = base.get("continuous", {})
        if not isinstance(categorical, dict):
            categorical = {}
        if not isinstance(continuous, dict):
            continuous = {}
        normalized["base_palette"] = {
            "categorical": categorical,
            "continuous": continuous,
        }
        path = self._config_path(project_id)
        path.write_text(json.dumps(normalized, indent=2))
        return normalized


display_config_service = DisplayConfigService()

