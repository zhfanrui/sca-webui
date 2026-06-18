from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from contextlib import asynccontextmanager
import os

# Import routers
from app.api.projects import router as projects_router
from app.api.analysis import router as analysis_router
from app.api.plots import router as plots_router
from app.api.export import router as export_router
from app.api.data_check import router as data_check_router
from app.api.data_keys import router as data_keys_router
from app.api.markers import router as markers_router
from app.api.annotation import router as annotation_router
from app.api.settings import router as settings_router
from app.api.display_config import router as display_config_router

# Ensure data directory exists
DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
os.makedirs(DATA_DIR, exist_ok=True)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    print(f"Data directory: {DATA_DIR}")
    yield
    # Shutdown
    print("Shutting down...")

app = FastAPI(
    title="SCA WebUI API",
    description="Single Cell Analysis Web UI Backend",
    version="1.0.0",
    lifespan=lifespan
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include routers
app.include_router(projects_router, prefix="/api/projects", tags=["projects"])
app.include_router(analysis_router, prefix="/api/projects", tags=["analysis"])
app.include_router(plots_router, prefix="/api/projects", tags=["plots"])
app.include_router(export_router, prefix="/api/projects", tags=["export"])
app.include_router(data_check_router, prefix="/api/projects", tags=["data_check"])
app.include_router(data_keys_router, prefix="/api/projects", tags=["data_keys"])
app.include_router(markers_router, prefix="/api/projects", tags=["markers"])
app.include_router(annotation_router, prefix="/api/projects", tags=["annotation"])
app.include_router(settings_router, prefix="/api/settings", tags=["settings"])
app.include_router(display_config_router, prefix="/api/projects", tags=["display_config"])

@app.get("/api/health")
async def health_check():
    return {"status": "healthy", "version": "1.0.0"}

# Serve static files from the React app
frontend_dist = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend", "dist")

if os.path.exists(frontend_dist):
    app.mount("/assets", StaticFiles(directory=os.path.join(frontend_dist, "assets")), name="assets")

    @app.get("/{path:path}")
    async def serve_frontend(path: str):
        # If the path looks like an API call or file that doesn't exist, 
        # return index.html for React Router to handle
        file_path = os.path.join(frontend_dist, path)
        if os.path.isfile(file_path):
            return FileResponse(file_path)
        return FileResponse(os.path.join(frontend_dist, "index.html"))
else:
    print(f"Warning: Frontend dist directory not found at {frontend_dist}. Build the frontend first.")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
