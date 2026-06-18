import anndata as ad
from typing import Dict, Any

def filter_clusters_by_min_cells(
    adata: ad.AnnData,
    source_column: str = "leiden",
    min_cluster_cells: int = 0,
) -> ad.AnnData:
    if source_column not in adata.obs.columns:
        raise ValueError(f"Column '{source_column}' not found in obs")

    threshold = int(min_cluster_cells or 0)
    if threshold <= 1:
        return adata

    labels = adata.obs[source_column].astype(str)
    counts = labels.value_counts()
    keep_clusters = counts[counts >= threshold].index
    if len(keep_clusters) == 0:
        raise ValueError(
            f"No clusters meet min_cluster_cells={threshold}. "
            f"Try lowering the threshold."
        )
    keep_mask = labels.isin(keep_clusters).values
    if int(keep_mask.sum()) == 0:
        raise ValueError("Cluster-size filter removed all cells")
    return adata[keep_mask].copy()


def run_annotation(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Assign cell type labels to clusters"""
    annotation_map = params.get("annotation_map", {})
    source_column = params.get("source_column", "leiden")
    
    if source_column not in adata.obs.columns:
        # Fallback to leiden if source_column doesn't exist
        print(f"Warning: {source_column} not found in obs. Defaulting to 'leiden'.")
        source_column = "leiden"
        
    if source_column not in adata.obs.columns:
        print("Error: No cluster column found for annotation.")
        return adata

    # Create cell_type column
    # Use the original cluster as fallback if not in map
    adata.obs["cell_type"] = adata.obs[source_column].map(
        lambda x: annotation_map.get(str(x), str(x))
    ).astype('category')
    
    return adata
