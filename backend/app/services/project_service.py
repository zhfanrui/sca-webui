import os
import json
import uuid
from datetime import datetime
from typing import List, Optional
from pathlib import Path

from app.models.project import Project, ProjectStatus

DATA_DIR = Path(__file__).parent.parent.parent / "data"
PROJECTS_FILE = DATA_DIR / "projects.json"

class ProjectService:
    def __init__(self):
        self.projects_file = PROJECTS_FILE
        self._ensure_data_dir()
        self._ensure_projects_file()
    
    def _ensure_data_dir(self):
        """Ensure data directory exists"""
        DATA_DIR.mkdir(parents=True, exist_ok=True)
    
    def _ensure_projects_file(self):
        """Ensure projects.json exists"""
        if not self.projects_file.exists():
            self.projects_file.write_text(json.dumps({}))
    
    def _load_projects(self) -> dict:
        return json.loads(self.projects_file.read_text())
    
    def _save_projects(self, projects: dict):
        self.projects_file.write_text(json.dumps(projects, indent=2, default=str))
    
    def create_project(self, name: str) -> Project:
        project_id = str(uuid.uuid4())[:8]
        now = datetime.now()
        
        project = Project(
            id=project_id,
            name=name,
            created_at=now,
            updated_at=now,
            status=ProjectStatus.CREATED
        )
        
        projects = self._load_projects()
        projects[project_id] = project.dict()
        self._save_projects(projects)
        
        # Create project directory
        project_dir = DATA_DIR / project_id
        project_dir.mkdir(exist_ok=True)
        
        return project
    
    def get_project(self, project_id: str) -> Optional[Project]:
        projects = self._load_projects()
        if project_id not in projects:
            return None
        return Project(**projects[project_id])
    
    def get_all_projects(self) -> List[Project]:
        projects = self._load_projects()
        return [Project(**p) for p in projects.values()]
    
    def update_project(self, project: Project) -> Project:
        projects = self._load_projects()
        project.updated_at = datetime.now()
        projects[project.id] = project.dict()
        self._save_projects(projects)
        return project
    
    def import_project_config(self, config_data: dict) -> Project:
        """Create a new project from an imported config"""
        project_name = config_data.get("project_name", f"Imported Project {datetime.now().strftime('%Y%m%d_%H%M')}")
        project = self.create_project(project_name)
        
        # Update with imported metadata if available
        data_info = config_data.get("data", {})
        project.data_path = data_info.get("file_path", "")
        project.n_cells = data_info.get("n_cells", 0)
        project.n_genes = data_info.get("n_genes", 0)
        
        # Import analysis history if present
        pipeline = config_data.get("pipeline", [])
        if pipeline:
            project.analysis_history = pipeline
            project.status = ProjectStatus.UPLOADED if project.data_path else ProjectStatus.CREATED
            
            # If there's history, mark as analyzed/completed if appropriate
            if len(pipeline) > 0:
                last_step = pipeline[-1].get("step")
                if last_step:
                    try:
                        project.status = ProjectStatus(last_step)
                    except ValueError:
                        project.status = last_step # Fallback or handle error
        
        self.update_project(project)
        return project

    def delete_project(self, project_id: str) -> bool:
        projects = self._load_projects()
        if project_id not in projects:
            return False
        
        del projects[project_id]
        self._save_projects(projects)
        
        # Remove project directory
        import shutil
        project_dir = DATA_DIR / project_id
        if project_dir.exists():
            shutil.rmtree(project_dir)
        
        return True
    
    def get_project_dir(self, project_id: str) -> Path:
        return DATA_DIR / project_id

# Singleton instance
project_service = ProjectService()
