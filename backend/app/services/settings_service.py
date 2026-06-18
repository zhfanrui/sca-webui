import json
import os
from pathlib import Path

from app.models.settings import GlobalSettings
from app.services.project_service import DATA_DIR

SETTINGS_FILE = DATA_DIR / "settings.json"


class SettingsService:
    def __init__(self):
        self.settings_file = SETTINGS_FILE
        self._ensure_settings_file()

    def _dedupe_dirs(self, dirs):
        result = []
        seen = set()
        for d in dirs:
            p = (d or "").strip()
            if not p or p in seen:
                continue
            seen.add(p)
            result.append(p)
        return result

    def _default_settings(self) -> GlobalSettings:
        scan_dirs = self._dedupe_dirs([
            "/Users/rfan/Work/scanpy_gui/data",
            "/Users/rfan/data",
            os.path.expanduser("~/data"),
            os.path.expanduser("~/Downloads"),
        ])
        return GlobalSettings(
            scan_directories=scan_dirs,
            default_browse_directory=scan_dirs[0],
            plot_max_points=10000,
            explorer_max_points=10000,
            annotation_marker_top_n_default=30,
            annotation_neighbors_default=3,
            results_table_top_n_default=20,
        )

    def _ensure_settings_file(self):
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        if not self.settings_file.exists():
            self.settings_file.write_text(json.dumps(self._default_settings().dict(), indent=2))

    def get_settings(self) -> GlobalSettings:
        try:
            data = json.loads(self.settings_file.read_text())
            settings = GlobalSettings(**data)
        except Exception:
            settings = self._default_settings()

        if not settings.scan_directories:
            settings.scan_directories = self._default_settings().scan_directories

        if not settings.default_browse_directory:
            settings.default_browse_directory = settings.scan_directories[0]

        return settings

    def save_settings(self, settings: GlobalSettings) -> GlobalSettings:
        # Basic normalization/guards
        settings.scan_directories = self._dedupe_dirs(settings.scan_directories)

        if not settings.scan_directories:
            settings.scan_directories = self._default_settings().scan_directories

        if not settings.default_browse_directory:
            settings.default_browse_directory = settings.scan_directories[0]

        settings.plot_max_points = max(1000, int(settings.plot_max_points))
        settings.explorer_max_points = max(1000, int(settings.explorer_max_points))
        settings.annotation_marker_top_n_default = max(1, int(settings.annotation_marker_top_n_default))
        settings.annotation_neighbors_default = max(1, min(20, int(settings.annotation_neighbors_default)))
        settings.results_table_top_n_default = max(1, min(200, int(settings.results_table_top_n_default)))

        self.settings_file.write_text(json.dumps(settings.dict(), indent=2))
        return settings


settings_service = SettingsService()
