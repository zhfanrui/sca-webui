from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from typing import List, Optional
import os
import re
from pathlib import Path
from pydantic import BaseModel
import anndata as ad

from app.models.project import Project, ProjectCreate, ProjectResponse, ProjectStatus, SubsetRequest, MergeRequest
from app.services.project_service import project_service, DATA_DIR
from app.utils.file_handlers import get_file_format, read_adata, get_adata_path
from app.utils.gene_ids import normalize_adata_gene_names
from app.utils.subset import apply_subset
from app.utils.merge_utils import merge_anndata_objects, validate_merge_compatibility
from app.utils.species import detect_species
from app.services.settings_service import settings_service
from app.core.spatial import (
    extract_and_register_spatial_coords,
    extract_and_register_spatial_coords_from_file,
)
import yaml

router = APIRouter()

class MultiUploadRequest(BaseModel):
    file_paths: List[str]
    batch_labels: Optional[List[str]] = None
    batch_key: str = "batch"
    join: str = "inner"  # 'inner' or 'outer'
    is_spatial: bool = False
    spatial_platform: Optional[str] = None

@router.get("", response_model=dict)
async def list_projects():
    """List all projects"""
    projects = project_service.get_all_projects()
    return {"projects": [p.dict() for p in projects]}

@router.post("", response_model=Project)
async def create_project(project_data: ProjectCreate):
    """Create a new project"""
    project = project_service.create_project(project_data.name)
    return project

@router.get("/{project_id}", response_model=Project)
async def get_project(project_id: str):
    """Get project details"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # Sync cached metadata from current effective data source (processed preferred)
    adata_path = get_adata_path(project_id, project)
    if adata_path and adata_path.exists():
        try:
            adata = read_adata(str(adata_path), backed='r')
            project.obs_keys = list(adata.obs.columns)
            project.species = detect_species(adata)
            project.n_cells = adata.n_obs
            project.n_genes = adata.n_vars
            project.data_path = str(adata_path)
            project = project_service.update_project(project)
        except Exception as e:
            print(f"Warning: Could not refresh project metadata: {e}")
    
    return project

@router.delete("/{project_id}")
async def delete_project(project_id: str):
    """Delete a project"""
    success = project_service.delete_project(project_id)
    if not success:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"message": "Project deleted successfully"}

@router.post("/import", response_model=Project)
async def import_project(file: UploadFile = File(...)):
    """Import a project from a YAML config file"""
    if not file.filename.endswith(('.yaml', '.yml')):
        raise HTTPException(status_code=400, detail="Invalid file format. Please upload a YAML file.")
    
    try:
        content = await file.read()
        config_data = yaml.safe_load(content)
        project = project_service.import_project_config(config_data)
        return project
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Error importing config: {str(e)}")

@router.get("/browse/directories")
async def get_data_directories():
    """Get available data directories"""
    settings = settings_service.get_settings()
    available_dirs = []
    for dir_path in settings.scan_directories:
        exists = os.path.exists(dir_path)
        available_dirs.append({
            "path": dir_path,
            "name": os.path.basename(dir_path) or dir_path,
            "exists": exists
        })
    return {
        "directories": available_dirs,
        "default_browse_directory": settings.default_browse_directory
    }

def _match_first_existing(base_dir: Path, candidates: List[str]) -> Optional[Path]:
    """Return first existing file in candidates (relative names)."""
    for name in candidates:
        path = base_dir / name
        if path.exists() and path.is_file():
            return path
    return None

def _discover_10x_triads(base_dir: Path):
    """
    Discover 10x MTX triads in one directory.
    Supports both no-prefix and prefix naming:
    - matrix.mtx(.gz), barcodes.tsv(.gz), features.tsv|genes.tsv(.gz)
    - <prefix>matrix.mtx(.gz), <prefix>barcodes.tsv(.gz), <prefix>features.tsv|genes.tsv(.gz)
    """
    triads = []
    matrix_suffixes = ("matrix.mtx", "matrix.mtx.gz")
    matrix_files = [p for p in base_dir.iterdir() if p.is_file() and p.name.endswith(matrix_suffixes)]

    for matrix_file in matrix_files:
        name = matrix_file.name
        if name.endswith("matrix.mtx.gz"):
            prefix = name[:-len("matrix.mtx.gz")]
        else:
            prefix = name[:-len("matrix.mtx")]

        barcodes = _match_first_existing(
            base_dir,
            [
                f"{prefix}barcodes.tsv.gz",
                f"{prefix}barcodes.tsv",
            ],
        )
        features = _match_first_existing(
            base_dir,
            [
                f"{prefix}features.tsv.gz",
                f"{prefix}features.tsv",
                f"{prefix}genes.tsv.gz",
                f"{prefix}genes.tsv",
            ],
        )

        if not barcodes or not features:
            continue

        modified = max(
            matrix_file.stat().st_mtime,
            barcodes.stat().st_mtime,
            features.stat().st_mtime,
        )

        triads.append(
            {
                "prefix": prefix,
                "matrix_path": matrix_file,
                "modified": modified,
            }
        )

    return triads

def _display_prefix(prefix: str) -> str:
    """Format prefix for UI display (trim trailing underscores)."""
    return prefix.rstrip("_")


def _coord_file_candidates_for_data_file(data_file_path: str) -> List[Path]:
    """
    Find possible coordinate files in the same directory as the uploaded data file.
    Ranking priority:
    1) Same-stem / shared-prefix name matches
    2) Name contains coordinate keywords
    3) Preferred tabular suffixes (.csv/.tsv/.txt/.parquet)
    """
    path = Path(data_file_path)
    parent = path.parent if path.is_file() else path
    if not parent.exists() or not parent.is_dir():
        return []

    def _is_tabular_candidate(p: Path) -> bool:
        n = p.name.lower()
        return (
            n.endswith(".csv")
            or n.endswith(".csv.gz")
            or n.endswith(".tsv")
            or n.endswith(".tsv.gz")
            or n.endswith(".txt")
            or n.endswith(".txt.gz")
            or n.endswith(".parquet")
            or n.endswith(".parquet.gz")
        )

    keywords = ("coord", "spatial", "position", "centroid", "cellpos", "cells")
    exclude_tokens = (
        "barcode",
        "barcodes",
        "feature",
        "features",
        "gene",
        "genes",
        "matrix",
        "count",
        "counts",
        "expression",
    )
    data_stem = path.stem.lower()
    if data_stem.endswith(".mtx"):
        data_stem = data_stem[:-4]
    normalized_stem = data_stem
    for token in ("cell_feature_matrix", "feature_matrix", "matrix"):
        normalized_stem = normalized_stem.replace(token, "")
    normalized_stem = normalized_stem.strip("_- ")

    prefix_hints = [normalized_stem, data_stem]
    prefix_hints = [h for h in prefix_hints if h]

    scored: List[tuple[int, Path]] = []
    for candidate in parent.iterdir():
        if not candidate.is_file():
            continue
        if candidate.resolve() == path.resolve():
            continue
        if not _is_tabular_candidate(candidate):
            continue

        name_lower = candidate.name.lower()
        if any(tok in name_lower for tok in exclude_tokens):
            continue
        score = 0
        if any(k in name_lower for k in keywords):
            score += 5
        for hint in prefix_hints:
            if hint and hint in name_lower:
                score += 8
                break
        # Strong hint for Xenium convention: *_cells.parquet(.gz)
        if "_cells.parquet" in name_lower:
            score += 7
        # Prefer common coordinate naming
        if "coordinate" in name_lower or "coordinates" in name_lower:
            score += 3
        if "centroid" in name_lower:
            score += 2
        # Reward long common prefix (helps GSM*_Region_* style names)
        common_prefix_len = len(os.path.commonprefix([name_lower, data_stem]))
        if common_prefix_len >= 12:
            score += min(6, common_prefix_len // 4)
        if name_lower.endswith(".csv") or name_lower.endswith(".csv.gz") or name_lower.endswith(".tsv") or name_lower.endswith(".tsv.gz"):
            score += 1

        if score > 0:
            scored.append((score, candidate))

    scored.sort(key=lambda x: (-x[0], x[1].name))
    return [p for _, p in scored]


def _spatial_sidecar_preview(data_file_path: str) -> tuple[bool, Optional[str]]:
    candidates = _coord_file_candidates_for_data_file(data_file_path)
    if not candidates:
        return False, None
    return True, str(candidates[0].absolute())

@router.get("/browse/files")
async def browse_files(
    directory: Optional[str] = None,
    pattern: str = "*.h5ad"
):
    """Browse files in a directory"""
    if not directory:
        settings = settings_service.get_settings()
        directory = settings.default_browse_directory
        if not directory:
            existing = [d for d in settings.scan_directories if os.path.exists(d)]
            directory = existing[0] if existing else (settings.scan_directories[0] if settings.scan_directories else None)
        if not directory:
            raise HTTPException(status_code=400, detail="No browse directory configured in global settings")

    if not os.path.exists(directory):
        raise HTTPException(status_code=404, detail=f"Directory not found: {directory}")
    
    try:
        files = []
        dir_path = Path(directory)
        seen_files = set()

        # 遍历根目录和所有子目录
        all_dirs = [dir_path] + [p for p in dir_path.rglob("*") if p.is_dir()]
        seen_dirs = set()
        triad_dirs = set()

        # 1. 递归扫描所有目录内的 10X triad（支持多个 prefix）
        for scan_dir in all_dirs:
            try:
                triads = _discover_10x_triads(scan_dir)
            except Exception:
                continue
            for triad in triads:
                matrix_path = triad["matrix_path"]
                prefix = triad["prefix"]
                cleaned_prefix = _display_prefix(prefix)
                try:
                    relative_name = str(matrix_path.relative_to(dir_path))
                except Exception:
                    relative_name = matrix_path.name
                batch_label = cleaned_prefix if cleaned_prefix else matrix_path.parent.name
                spatial_detected, spatial_coord_path = _spatial_sidecar_preview(str(matrix_path.absolute()))
                files.append({
                    "name": f"📊 {relative_name}",
                    "path": str(matrix_path.absolute()),
                    "size": matrix_path.stat().st_size,
                    "size_formatted": format_file_size(matrix_path.stat().st_size),
                    "modified": triad["modified"],
                    "format": "mtx",
                    "batch_label": batch_label,
                    "spatial_detected": spatial_detected,
                    "spatial_coord_path": spatial_coord_path,
                })
                seen_files.add(str(matrix_path.resolve()))
                triad_dirs.add(str(matrix_path.parent.resolve()))

        # 2. 递归扫描可直接选择的 10X MTX 目录
        for scan_dir in all_dirs:
            if scan_dir == dir_path:
                continue
            try:
                # 已识别出 triad 的目录不再重复加 folder 入口
                if str(scan_dir.resolve()) in triad_dirs:
                    continue
                fmt = get_file_format(str(scan_dir))
                if fmt != "10x_mtx":
                    continue
                resolved_dir = str(scan_dir.resolve())
                if resolved_dir in seen_dirs:
                    continue
                seen_dirs.add(resolved_dir)
                stat = scan_dir.stat()
                try:
                    relative_name = str(scan_dir.relative_to(dir_path))
                except Exception:
                    relative_name = scan_dir.name
                spatial_detected, spatial_coord_path = _spatial_sidecar_preview(str(scan_dir.absolute()))
                files.append({
                    "name": f"📁 {relative_name}",
                    "path": str(scan_dir.absolute()),
                    "size": 0,
                    "size_formatted": "Folder",
                    "modified": stat.st_mtime,
                    "format": "10x_mtx",
                    "spatial_detected": spatial_detected,
                    "spatial_coord_path": spatial_coord_path,
                })
            except Exception:
                continue

        # 3. 递归扫描常规文件
        patterns = ["*.h5ad", "*.h5", "*.loom", "*.mtx", "*.mtx.gz"]
        
        for pattern in patterns:
            for file_path in dir_path.rglob(pattern):
                resolved = str(file_path.resolve()) if file_path.exists() else str(file_path)
                if file_path.is_file() and resolved not in seen_files:
                    seen_files.add(resolved)
                    stat = file_path.stat()
                    
                    # Use detected format instead of placeholder "file" when possible.
                    try:
                        fmt = get_file_format(str(file_path))
                    except Exception:
                        fmt = None
                    try:
                        relative_name = str(file_path.relative_to(dir_path))
                    except Exception:
                        relative_name = file_path.name
                    name = relative_name
                    prefix = ""
                    file_name = file_path.name
                    if fmt == "mtx" and "matrix.mtx" in file_name:
                         if file_name.endswith("matrix.mtx.gz"):
                             prefix = file_name[:-len("matrix.mtx.gz")]
                         else:
                             prefix = file_name[:-len("matrix.mtx")]
                         name = f"📊 {name}"
                    else:
                        if file_path.suffix.lower() in [".h5ad", ".h5", ".loom"]:
                            name = f"📄 {name}"
                        else:
                            name = f"📦 {name}"
                    batch_label = _display_prefix(prefix) if prefix else file_path.stem

                    spatial_detected, spatial_coord_path = _spatial_sidecar_preview(str(file_path.absolute()))
                    files.append({
                        "name": name,
                        "path": str(file_path.absolute()),
                        "size": stat.st_size,
                        "size_formatted": format_file_size(stat.st_size),
                        "modified": stat.st_mtime,
                        "format": fmt if fmt else "file",
                        "batch_label": batch_label,
                        "spatial_detected": spatial_detected,
                        "spatial_coord_path": spatial_coord_path,
                    })
        
        # 按修改时间排序
        files.sort(key=lambda x: x["modified"], reverse=True)
        
        return {
            "directory": directory,
            "files": files,
            "count": len(files)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error browsing directory: {str(e)}")

def format_file_size(size_bytes: int) -> str:
    """Format file size to human readable"""
    for unit in ['B', 'KB', 'MB', 'GB']:
        if size_bytes < 1024:
            return f"{size_bytes:.1f} {unit}"
        size_bytes /= 1024
    return f"{size_bytes:.1f} TB"

def _extract_barcode_suffixes(adata: ad.AnnData) -> List[str]:
    """Extract trailing barcode suffix ids from obs_names, e.g. AAAC-1 -> 1."""
    suffixes = set()
    for bc in adata.obs_names.astype(str):
        m = re.search(r"-(\d+)$", bc)
        if m:
            suffixes.add(m.group(1))
    return sorted(suffixes, key=lambda x: int(x))

def _assign_sample_from_barcodes(adata: ad.AnnData, sample_column: str = "sample"):
    """Create sample column using barcode suffix ids with default names."""
    sample_values = []
    for bc in adata.obs_names.astype(str):
        m = re.search(r"-(\d+)$", bc)
        if m:
            sid = m.group(1)
            sample_values.append(f"sample_{sid}")
        else:
            sample_values.append("sample_unknown")
    adata.obs[sample_column] = sample_values
    return adata

@router.post("/{project_id}/upload", response_model=Project)
async def upload_data(
    project_id: str,
    file_path: str = Form(...),
    file_format: str = Form(None),
    is_spatial: bool = Form(False),
    spatial_platform: Optional[str] = Form(None),
):
    """Upload data file to project using local file path"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    # 验证文件路径是否存在
    if not os.path.exists(file_path):
        raise HTTPException(status_code=400, detail=f"File not found: {file_path}")
    
    # 自动检测文件格式（兼容前端占位值：file/auto/空）
    detected_format = (file_format or "").strip().lower()
    if detected_format in {"", "file", "auto"}:
        try:
            detected_format = get_file_format(file_path)
        except Exception:
            detected_format = None
    
    auto_coord_candidates = _coord_file_candidates_for_data_file(file_path)
    effective_is_spatial = bool(is_spatial or len(auto_coord_candidates) > 0)
    spatial_platform_normalized = (spatial_platform or "").strip().lower() if effective_is_spatial else None
    if effective_is_spatial and not spatial_platform_normalized:
        spatial_platform_normalized = "xenium"
    if effective_is_spatial and spatial_platform_normalized != "xenium":
        raise HTTPException(status_code=400, detail="When is_spatial=true, spatial_platform must be 'xenium'.")

    # Read and get basic info
    try:
        # 直接读取原始文件
        adata = read_adata(file_path, detected_format)
        gene_name_norm = normalize_adata_gene_names(adata)
        spatial_meta = None
        if effective_is_spatial:
            try:
                auto_detect_errors: List[str] = []
                # Prefer sidecar coordinates for non-h5ad files (typical Xenium h5 path)
                for cand in auto_coord_candidates:
                    matched = False
                    for join_key in ("barcode", "obs_names"):
                        try:
                            spatial_meta = extract_and_register_spatial_coords_from_file(
                                adata,
                                coords_path=str(cand),
                                platform=spatial_platform_normalized or "xenium",
                                join_key=join_key,
                                sample_key=None,
                                coords_format="auto",
                            )
                            matched = True
                            break
                        except Exception as cand_exc:
                            auto_detect_errors.append(f"{cand.name}[{join_key}]: {cand_exc}")
                    if matched:
                        break

                # For h5ad + user-selected ST, explicitly validate metadata coordinates.
                # Also serve as fallback when no sidecar match exists.
                if spatial_meta is None and (detected_format == "h5ad" and is_spatial):
                    spatial_meta = extract_and_register_spatial_coords(
                        adata,
                        platform=spatial_platform_normalized or "xenium",
                    )
                elif spatial_meta is None and len(auto_coord_candidates) == 0:
                    # No sidecar found: fallback to embedded coordinates.
                    spatial_meta = extract_and_register_spatial_coords(
                        adata,
                        platform=spatial_platform_normalized or "xenium",
                    )

                if spatial_meta is None:
                    raise ValueError(
                        f"No usable spatial coordinates for '{Path(file_path).name}'. "
                        f"Candidates: {[c.name for c in auto_coord_candidates[:6]] if auto_coord_candidates else 'none'}. "
                        f"Tried: {auto_detect_errors[:8] if auto_detect_errors else 'none'}."
                    )
                if auto_detect_errors:
                    spatial_meta["auto_detect_attempts"] = auto_detect_errors
            except Exception as spatial_exc:
                raise HTTPException(status_code=400, detail=f"Spatial coordinate parsing failed: {spatial_exc}") from spatial_exc

        # For MTX uploads, split samples by barcode suffix with default sample names.
        mtx_suffixes = []
        if detected_format in ["mtx", "10x_mtx"]:
            mtx_suffixes = _extract_barcode_suffixes(adata)
            if len(mtx_suffixes) > 0:
                adata = _assign_sample_from_barcodes(adata, sample_column="sample")

        project_dir = project_service.get_project_dir(project_id)
        project_dir.mkdir(parents=True, exist_ok=True)

        # Persist canonical converted h5ad copy for all formats.
        new_data_path = project_dir / "data.h5ad"
        adata.write(str(new_data_path))
        project.data_path = str(new_data_path)

        project.n_cells = adata.n_obs
        project.n_genes = adata.n_vars
        project.status = ProjectStatus.UPLOADED
        project.obs_keys = [str(c) for c in adata.obs.columns]
        project.species = detect_species(adata)
        project.source_paths = [file_path]
        project.modality = "spatial" if effective_is_spatial else "single_cell"
        project.spatial_platform = spatial_platform_normalized if effective_is_spatial else None
        project.has_spatial_coords = bool(effective_is_spatial and "spatial" in adata.obsm)
        project.spatial_coord_key = "spatial" if project.has_spatial_coords else None
        project.source_meta = {
            "source_type": "single_upload",
            "format": detected_format or "auto",
            "gene_id_normalization": gene_name_norm,
        }
        if effective_is_spatial and spatial_meta is not None:
            project.source_meta["spatial"] = spatial_meta
        if detected_format in ["mtx", "10x_mtx"] and len(mtx_suffixes) > 0:
            project.batch_key = "sample"
            project.source_meta["barcode_sample_suffixes"] = mtx_suffixes
            project.source_meta["sample_column"] = "sample"
        project = project_service.update_project(project)
        
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        print(f"Error loading file: {str(e)}")
        print(traceback.format_exc())
        raise HTTPException(status_code=400, detail=f"Error reading file: {str(e)}")
    
    return project

@router.post("/{project_id}/upload-multiple", response_model=Project)
async def upload_multiple_data(project_id: str, request: MultiUploadRequest):
    """Upload multiple files and merge them into the target project."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    if len(request.file_paths) < 2:
        raise HTTPException(status_code=400, detail="Please select at least 2 files for multi-upload")

    if request.join not in ["inner", "outer"]:
        raise HTTPException(status_code=400, detail="join must be 'inner' or 'outer'")

    auto_spatial_flags = []
    for fp in request.file_paths:
        auto_spatial_flags.append(len(_coord_file_candidates_for_data_file(fp)) > 0)
    effective_is_spatial = bool(request.is_spatial or (len(auto_spatial_flags) > 0 and any(auto_spatial_flags)))
    spatial_platform_normalized = (request.spatial_platform or "").strip().lower() if effective_is_spatial else None
    if effective_is_spatial and not spatial_platform_normalized:
        spatial_platform_normalized = "xenium"
    if effective_is_spatial and spatial_platform_normalized != "xenium":
        raise HTTPException(status_code=400, detail="When is_spatial=true, spatial_platform must be 'xenium'.")

    if request.batch_labels and len(request.batch_labels) != len(request.file_paths):
        raise HTTPException(status_code=400, detail="batch_labels must have the same length as file_paths")

    for fp in request.file_paths:
        if not os.path.exists(fp):
            raise HTTPException(status_code=400, detail=f"File not found: {fp}")

    adata_list = []
    batch_categories = []
    gene_name_norms = []
    spatial_meta_by_file = []
    spatial_adata_list = []
    spatial_batch_categories = []
    spatial_gene_name_norms = []
    spatial_source_paths = []

    for i, fp in enumerate(request.file_paths):
        path = Path(fp)
        label = None
        if request.batch_labels:
            label = request.batch_labels[i].strip()
        if not label:
            name = path.name
            if name.endswith("matrix.mtx.gz"):
                label = name[:-len("matrix.mtx.gz")]
            elif name.endswith("matrix.mtx"):
                label = name[:-len("matrix.mtx")]
            else:
                label = path.stem
            if not label:
                label = path.parent.name

        # Ensure unique category names
        base = label
        suffix = 2
        while label in batch_categories:
            label = f"{base}_{suffix}"
            suffix += 1

        try:
            detected_format = get_file_format(fp)
            adata = read_adata(fp, detected_format)
            gene_name_norms.append({
                "file": str(path.name),
                "result": normalize_adata_gene_names(adata),
            })

            if effective_is_spatial:
                spatial_meta_one = None
                coord_candidates = _coord_file_candidates_for_data_file(fp)
                auto_detect_errors: List[str] = []
                for cand in coord_candidates:
                    matched = False
                    for join_key in ("barcode", "obs_names"):
                        try:
                            spatial_meta_one = extract_and_register_spatial_coords_from_file(
                                adata,
                                coords_path=str(cand),
                                platform=spatial_platform_normalized or "xenium",
                                join_key=join_key,
                                sample_key=None,
                                coords_format="auto",
                            )
                            matched = True
                            break
                        except Exception as cand_exc:
                            auto_detect_errors.append(f"{cand.name}[{join_key}]: {cand_exc}")
                    if matched:
                        break

                if spatial_meta_one is None:
                    # For h5ad with explicit ST selection, also check metadata coordinates.
                    if detected_format == "h5ad" and request.is_spatial:
                        try:
                            spatial_meta_one = extract_and_register_spatial_coords(
                                adata,
                                platform=spatial_platform_normalized or "xenium",
                            )
                        except Exception:
                            spatial_meta_one = None
                if auto_detect_errors:
                    if spatial_meta_one is not None:
                        spatial_meta_one["auto_detect_attempts"] = auto_detect_errors
                # Multi-file ST mode: keep only samples with usable coordinates.
                if spatial_meta_one is not None:
                    spatial_meta_one["source_file"] = str(path.name)
                    spatial_meta_by_file.append(spatial_meta_one)
                    spatial_adata_list.append(adata)
                    spatial_batch_categories.append(label)
                    spatial_gene_name_norms.append({
                        "file": str(path.name),
                        "result": gene_name_norms[-1]["result"],
                    })
                    spatial_source_paths.append(fp)
            else:
                adata_list.append(adata)
                batch_categories.append(label)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Error loading {path.name}: {str(e)}")

    if effective_is_spatial:
        if len(spatial_adata_list) == 0:
            raise HTTPException(
                status_code=400,
                detail="No samples with usable spatial coordinates were found. "
                       "Please ensure each sample has a matching coordinate sidecar file.",
            )
        adata_list = spatial_adata_list
        batch_categories = spatial_batch_categories
        gene_name_norms = spatial_gene_name_norms

    try:
        compatibility = validate_merge_compatibility(adata_list)
        print(f"Multi-upload compatibility: {compatibility}")

        merged_adata = merge_anndata_objects(
            adata_list=adata_list,
            batch_categories=batch_categories,
            batch_key=request.batch_key,
            join=request.join,
        )
        spatial_meta = None
        if effective_is_spatial:
            # Spatial coordinates should already exist from per-sample registration.
            if "spatial" not in merged_adata.obsm:
                spatial_meta = extract_and_register_spatial_coords(
                    merged_adata,
                    platform=spatial_platform_normalized or "xenium",
                )
            else:
                spatial_meta = {
                    "platform": spatial_platform_normalized or "xenium",
                    "coord_key": "spatial",
                    "coord_source": "multi_sample_auto",
                    "n_points": int(merged_adata.n_obs),
                    "sample_files": spatial_meta_by_file,
                }
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to merge selected files: {str(e)}")

    project_dir = project_service.get_project_dir(project_id)
    project_dir.mkdir(parents=True, exist_ok=True)
    new_data_path = project_dir / "data.h5ad"
    merged_adata.write(str(new_data_path))

    project.n_cells = merged_adata.n_obs
    project.n_genes = merged_adata.n_vars
    project.data_path = str(new_data_path)
    project.status = ProjectStatus.UPLOADED
    project.batch_key = request.batch_key
    project.obs_keys = [str(c) for c in merged_adata.obs.columns]
    project.species = detect_species(merged_adata)
    project.modality = "spatial" if effective_is_spatial else "single_cell"
    project.spatial_platform = spatial_platform_normalized if effective_is_spatial else None
    project.has_spatial_coords = bool(effective_is_spatial and "spatial" in merged_adata.obsm)
    project.spatial_coord_key = "spatial" if project.has_spatial_coords else None
    project.source_paths = request.file_paths
    project.source_meta = {
        "source_type": "multi_upload",
        "join": request.join,
        "batch_key": request.batch_key,
        "batch_categories": batch_categories,
        "gene_id_normalization": gene_name_norms,
    }
    if effective_is_spatial:
        project.source_paths = spatial_source_paths
        project.source_meta["dropped_non_spatial_files"] = [
            fp for fp in request.file_paths if fp not in set(spatial_source_paths)
        ]
    if effective_is_spatial and spatial_meta is not None:
        project.source_meta["spatial"] = spatial_meta
    project.analysis_history = []
    project = project_service.update_project(project)

    return project

@router.post("/{project_id}/subset", response_model=Project)
async def create_subset_project(project_id: str, request: SubsetRequest):
    """Create a new project from a subset of the current project.
    When preserve_state=True, keep analysis artifacts/status/history in the new project.
    """
    # 1. Get original project
    parent_project = project_service.get_project(project_id)
    if not parent_project:
        raise HTTPException(status_code=404, detail="Parent project not found")
    
    # 2. Load original data
    adata_path = get_adata_path(project_id, parent_project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Original data not found")
    
    try:
        # Load backed to save memory, we'll slice it then write
        adata = read_adata(str(adata_path), backed='r')
        
        # 3. Apply filters
        # apply_subset returns a View. 
        subset = apply_subset(adata, request.filters)
        
        if subset.n_obs == 0:
            raise HTTPException(status_code=400, detail="Subset is empty. Please check your filters.")
        
        # 4. Create new project
        new_project_name = request.name or f"{parent_project.name} (Subset)"
        new_project = project_service.create_project(new_project_name)
        
        # 5. Save subset data
        new_project_dir = project_service.get_project_dir(new_project.id)
        new_data_path = new_project_dir / "data.h5ad"
        
        # Write subset to new file directly
        # Since it's a view of a backed file, write() will handle the materialization to the new file
        subset.write(str(new_data_path))
        
        # 6. Clean up analysis artifacts only for true subset projects.
        if not bool(request.preserve_state):
            try:
                import scanpy as sc
                adata_new = sc.read_h5ad(str(new_data_path), backed='r+')

                keys_to_delete = list(adata_new.obsm.keys())
                for key in keys_to_delete:
                    del adata_new.obsm[key]

                keys_to_delete = list(adata_new.varm.keys())
                for key in keys_to_delete:
                    del adata_new.varm[key]

                adata_new.uns.clear()
            except Exception as e:
                print(f"Warning: Failed to clean up subset file: {e}")

        # 7. Update new project metadata
        new_project.n_cells = subset.n_obs
        new_project.n_genes = subset.n_vars
        new_project.data_path = str(new_data_path)
        new_project.status = parent_project.status if bool(request.preserve_state) else ProjectStatus.UPLOADED
        new_project.current_step = parent_project.current_step if bool(request.preserve_state) else 0
        new_project.analysis_history = [dict(h) for h in (parent_project.analysis_history or [])] if bool(request.preserve_state) else []
        new_project.obs_keys = [str(c) for c in subset.obs.columns]
        new_project.species = detect_species(subset)
        new_project.modality = parent_project.modality or "single_cell"
        new_project.spatial_platform = parent_project.spatial_platform
        new_project.has_spatial_coords = bool(new_project.modality == "spatial" and "spatial" in subset.obsm)
        new_project.spatial_coord_key = "spatial" if new_project.has_spatial_coords else None
        new_project.source_paths = list(parent_project.source_paths or [str(adata_path)])
        base_source_meta = dict(parent_project.source_meta or {}) if bool(request.preserve_state) else {}
        base_source_meta.update({
            "creation_type": "backup" if bool(request.preserve_state) else "subset",
            "parent_project_id": project_id,
            "parent_project_name": parent_project.name,
            "filters": request.filters,
            "preserve_state": bool(request.preserve_state),
        })
        new_project.source_meta = base_source_meta
            
        new_project = project_service.update_project(new_project)
        
        return new_project
        
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error creating subset: {str(e)}")

@router.post("/merge", response_model=Project)
async def merge_projects(request: MergeRequest):
    """Merge multiple projects into a new combined project"""
    # 1. Validate that all projects exist
    projects = []
    for project_id in request.project_ids:
        project = project_service.get_project(project_id)
        if not project:
            raise HTTPException(status_code=404, detail=f"Project {project_id} not found")
        projects.append(project)
    
    if len(projects) < 2:
        raise HTTPException(status_code=400, detail="Must provide at least 2 projects to merge")
    
    # 2. Load all AnnData objects
    adata_list = []
    batch_categories = []
    
    for project in projects:
        adata_path = get_adata_path(project.id, project)
        if not adata_path or not adata_path.exists():
            raise HTTPException(
                status_code=404, 
                detail=f"Data not found for project {project.name} ({project.id})"
            )
        
        try:
            adata = read_adata(str(adata_path))
            normalize_adata_gene_names(adata)
            adata_list.append(adata)
            batch_categories.append(project.name)
        except Exception as e:
            raise HTTPException(
                status_code=400,
                detail=f"Error loading data for project {project.name}: {str(e)}"
            )
    
    # 3. Validate compatibility
    try:
        compatibility = validate_merge_compatibility(adata_list)
        print(f"Merge compatibility check: {compatibility}")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Compatibility check failed: {str(e)}")
    
    # 4. Merge the data
    try:
        merged_adata = merge_anndata_objects(
            adata_list=adata_list,
            batch_categories=batch_categories,
            batch_key=request.batch_key,
            join=request.join
        )
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"Error merging data: {str(e)}")
    
    # 5. Create new project
    new_project = project_service.create_project(request.name)
    
    # 6. Save merged data
    new_project_dir = project_service.get_project_dir(new_project.id)
    new_data_path = new_project_dir / "data.h5ad"
    
    try:
        merged_adata.write(str(new_data_path))
    except Exception as e:
        # Clean up the project if save fails
        project_service.delete_project(new_project.id)
        raise HTTPException(status_code=500, detail=f"Error saving merged data: {str(e)}")
    
    # 7. Update project metadata
    new_project.n_cells = merged_adata.n_obs
    new_project.n_genes = merged_adata.n_vars
    new_project.data_path = str(new_data_path)
    new_project.status = ProjectStatus.UPLOADED  # Force re-analysis
    new_project.batch_key = request.batch_key
    new_project.obs_keys = [str(c) for c in merged_adata.obs.columns]
    new_project.species = detect_species(merged_adata)
    new_project.modality = "single_cell"
    new_project.spatial_platform = None
    new_project.has_spatial_coords = False
    new_project.spatial_coord_key = None
    new_project.source_projects = request.project_ids
    source_paths = []
    for p in projects:
        if p.source_paths:
            source_paths.extend([sp for sp in p.source_paths if sp])
        elif p.data_path:
            source_paths.append(p.data_path)
    # preserve order while deduplicating
    new_project.source_paths = list(dict.fromkeys(source_paths))
    new_project.merge_params = {
        "join": request.join,
        "batch_categories": batch_categories,
        "n_common_genes": compatibility.get("n_common_genes"),
        "n_total_genes": compatibility.get("n_total_genes"),
        "warnings": compatibility.get("warnings", [])
    }
    new_project.source_meta = {
        "creation_type": "merge",
        "batch_key": request.batch_key,
        "join_method": request.join,
        "source_project_ids": request.project_ids,
        "source_project_names": batch_categories,
        "n_common_genes": compatibility.get("n_common_genes"),
        "n_total_genes": compatibility.get("n_total_genes"),
    }
    
    new_project = project_service.update_project(new_project)
    
    return new_project
