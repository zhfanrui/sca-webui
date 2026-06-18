import anndata as ad
import scanpy as sc
from pathlib import Path
from typing import Optional, Any, List
import h5py

# Define DATA_DIR here to avoid circular imports from project_service
DATA_DIR = Path(__file__).parent.parent.parent / "data"

def get_source_paths(project: Any) -> List[str]:
    """Get source paths from project metadata."""
    if hasattr(project, "source_paths") and project.source_paths:
        return [str(p) for p in project.source_paths if p]
    return []

def get_adata_path(project_id: str, project: Any) -> Optional[Path]:
    """
    Get the path to AnnData file for a project.
    IMPORTANT: Prioritizes processed data in the project directory over the original path.
    """
    # 1. First priority: the processed data copy
    processed_path = DATA_DIR / project_id / "data.h5ad"
    if processed_path.exists():
        return processed_path

    # 2. Second priority: the data_path stored in project metadata (originally uploaded path)
    if hasattr(project, 'data_path') and project.data_path:
        path = Path(project.data_path)
        if path.exists():
            return path
    
    # 3. Third priority: source path(s) recorded in project metadata
    for source in get_source_paths(project):
        path = Path(source)
        if path.exists():
            return path
    
    return None

def get_file_format(file_path: str) -> str:
    """Detect file format from extension or directory content"""
    path = Path(file_path)
    
    if path.is_dir():
        # Check if it's a 10x MTX directory
        contents = [f.name for f in path.iterdir()]
        has_matrix = any(f.endswith(('matrix.mtx', 'matrix.mtx.gz')) for f in contents)
        has_features = any(f.endswith(('genes.tsv', 'genes.tsv.gz', 'features.tsv', 'features.tsv.gz')) for f in contents)
        has_barcodes = any(f.endswith(('barcodes.tsv', 'barcodes.tsv.gz')) for f in contents)
        if has_matrix and has_features and has_barcodes:
            return '10x_mtx'
        return 'directory'

    name_lower = path.name.lower()
    suffix = path.suffix.lower()

    if name_lower.endswith('.h5ad'):
        return 'h5ad'
    elif name_lower.endswith('.h5'):
        return '10x_h5'
    elif name_lower.endswith('.loom'):
        return 'loom'
    elif name_lower.endswith('.mtx') or name_lower.endswith('.mtx.gz'):
        return 'mtx'
    elif name_lower.endswith('.csv'):
        return 'csv'
    else:
        raise ValueError(f"Unsupported file format: {suffix}")

def read_adata(file_path: str, format: Optional[str] = None, backed: Optional[str] = None) -> ad.AnnData:
    """Read AnnData from various formats"""
    path = Path(file_path)
    if isinstance(format, str):
        format = format.strip().lower()
    if format in (None, "", "file", "auto"):
        format = get_file_format(file_path)
    
    if format == 'h5ad':
        return sc.read_h5ad(file_path, backed=backed)
    elif format == '10x_h5':
        # Try 10x reader first; fallback to h5ad for mislabeled .h5 files.
        # Some pipelines export generic HDF5/AnnData with .h5 suffix.
        try:
            return sc.read_10x_h5(file_path, gex_only=False)
        except Exception as e_10x:
            try:
                return sc.read_h5ad(file_path, backed=backed)
            except Exception as e_h5ad:
                keys_preview = []
                try:
                    with h5py.File(file_path, "r") as f:
                        keys_preview = list(f.keys())[:20]
                except Exception:
                    pass
                raise ValueError(
                    "Could not read .h5 file as 10x_h5 or h5ad. "
                    f"HDF5 top-level keys: {keys_preview}. "
                    f"10x_h5 error: {e_10x}. h5ad error: {e_h5ad}"
                )
    elif format == 'loom':
        return sc.read_loom(file_path)
    elif format in ['mtx', '10x_mtx']:
        # If it's an mtx file, use the parent directory
        # If it's a directory, use it directly
        read_path = str(path.parent) if path.is_file() else str(path)
        
        # Determine prefix if picking an individual file
        prefix = None
        if path.is_file():
            name = path.name
            if name.endswith("matrix.mtx.gz"):
                prefix = name[:-len("matrix.mtx.gz")]
            elif name.endswith("matrix.mtx"):
                prefix = name[:-len("matrix.mtx")]
        
        return sc.read_10x_mtx(read_path, prefix=prefix)
    elif format == 'csv':
        return sc.read_csv(file_path)
    else:
        raise ValueError(f"Unsupported format: {format}")

def subsample_adata(adata: ad.AnnData, n_cells: Optional[int] = None, 
                   fraction: Optional[float] = None, seed: int = 42) -> ad.AnnData:
    """Subsample AnnData for large datasets"""
    import numpy as np
    
    np.random.seed(seed)
    
    if fraction is not None:
        n_cells = int(adata.n_obs * fraction)
    
    if n_cells is None or n_cells >= adata.n_obs:
        return adata
    
    indices = np.random.choice(adata.n_obs, size=n_cells, replace=False)
    return adata[indices].copy()
