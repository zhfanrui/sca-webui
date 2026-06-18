from fastapi import APIRouter, HTTPException, Query
from typing import Any, Dict, List
import numpy as np
import scanpy as sc

from app.services.project_service import project_service
from app.utils.file_handlers import read_adata, get_adata_path

router = APIRouter()


def _cluster_sort_key(value: str):
    try:
        return (0, int(value))
    except (TypeError, ValueError):
        return (1, str(value))


@router.get("/{project_id}/annotation/context")
async def get_annotation_context(
    project_id: str,
    source_column: str = Query("leiden"),
    n_neighbors: int = Query(3, ge=1, le=20),
    metric: str = Query("euclidean"),
    marker_top_n: int = Query(30, ge=1, le=200),
):
    """Build annotation context with marker genes and cluster proximity from UMAP centroids."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")

    adata = read_adata(str(adata_path), backed='r')

    warnings: List[str] = []

    resolved_source_column = source_column
    if resolved_source_column not in adata.obs.columns:
        if "leiden" in adata.obs.columns:
            warnings.append(f"source_column '{source_column}' not found. Fallback to 'leiden'.")
            resolved_source_column = "leiden"
        else:
            raise HTTPException(status_code=400, detail=f"source_column '{source_column}' not found and 'leiden' is unavailable")

    if "X_umap" not in adata.obsm:
        raise HTTPException(status_code=400, detail="X_umap not found. Please run UMAP first.")

    if metric != "euclidean":
        warnings.append(f"metric '{metric}' is not supported. Fallback to 'euclidean'.")

    labels = adata.obs[resolved_source_column].astype(str).values
    clusters = sorted(np.unique(labels).tolist(), key=_cluster_sort_key)

    umap = adata.obsm["X_umap"]
    if umap.shape[1] < 2:
        raise HTTPException(status_code=400, detail="X_umap does not contain 2 dimensions")

    centroids: Dict[str, List[float]] = {}
    for cluster in clusters:
        idx = labels == cluster
        cluster_coords = umap[idx, :2]
        centroid = cluster_coords.mean(axis=0)
        centroids[cluster] = [round(float(centroid[0]), 3), round(float(centroid[1]), 3)]

    # Pairwise distance matrix between centroids
    distance_matrix: Dict[str, Dict[str, float]] = {c: {} for c in clusters}
    nearest_neighbors: Dict[str, List[Dict[str, Any]]] = {}

    for c1 in clusters:
        p1 = np.array(centroids[c1], dtype=float)
        dists: List[Dict[str, Any]] = []
        for c2 in clusters:
            p2 = np.array(centroids[c2], dtype=float)
            dist = float(np.linalg.norm(p1 - p2))
            dist = round(dist, 3)
            distance_matrix[c1][c2] = dist
            if c1 != c2:
                dists.append({"cluster": c2, "distance": dist})

        dists.sort(key=lambda x: x["distance"])
        nearest_neighbors[c1] = dists[: min(n_neighbors, len(dists))]

    # Ensure rank_genes_groups exists
    if "rank_genes_groups" not in adata.uns:
        if resolved_source_column in adata.obs.columns:
            if adata.isbacked:
                adata = adata.to_memory()
            sc.tl.rank_genes_groups(adata, resolved_source_column, method="wilcoxon")
        else:
            raise HTTPException(status_code=400, detail=f"No rank_genes_groups and cannot compute with '{resolved_source_column}'")

    result = adata.uns["rank_genes_groups"]
    groups = result["names"].dtype.names
    markers: Dict[str, List[str]] = {}
    for group in groups:
        genes = result["names"][group][:marker_top_n].tolist()
        markers[str(group)] = [str(g) for g in genes]

    return {
        "source_column": resolved_source_column,
        "metric": "euclidean",
        "clusters": clusters,
        "centroids": centroids,
        "nearest_neighbors": nearest_neighbors,
        "distance_matrix": distance_matrix,
        "marker_top_n": marker_top_n,
        "markers": markers,
        "warnings": warnings,
    }
