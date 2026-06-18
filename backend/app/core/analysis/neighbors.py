import anndata as ad
import scanpy as sc
from typing import Dict, Any


def run_neighbors_graph(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Compute and store KNN graph for downstream clustering/UMAP."""
    n_neighbors = int(params.get("n_neighbors", 10))
    n_pcs = int(params.get("n_pcs", 40))
    use_rep = params.get("use_rep")

    if n_neighbors < 2:
        raise ValueError("n_neighbors must be >= 2")
    if n_pcs < 1:
        raise ValueError("n_pcs must be >= 1")

    if use_rep:
        sc.pp.neighbors(adata, n_neighbors=n_neighbors, n_pcs=n_pcs, use_rep=use_rep)
    else:
        sc.pp.neighbors(adata, n_neighbors=n_neighbors, n_pcs=n_pcs)

    adata.uns["knn_params"] = {
        "n_neighbors": n_neighbors,
        "n_pcs": n_pcs,
        "use_rep": use_rep,
    }
    return adata
