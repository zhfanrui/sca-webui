import anndata as ad
from typing import Dict, Any

from app.core.plots.embedding import create_umap_plot as create_embedding_umap_plot

def create_umap_plot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Legacy wrapper; keep consistent behavior with embedding plot implementation."""
    return create_embedding_umap_plot(adata, params)
