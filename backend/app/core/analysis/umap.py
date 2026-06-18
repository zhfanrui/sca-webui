import anndata as ad
import scanpy as sc
from typing import Dict, Any

try:
    from scanpy_leiden_openmp import patch_scanpy, unpatch_scanpy
except ImportError:
    patch_scanpy = None
    unpatch_scanpy = None


def _run_scanpy_leiden(adata: ad.AnnData, resolution: float) -> None:
    sc.tl.leiden(
        adata,
        resolution=resolution,
        flavor="igraph",
        n_iterations=-1,
    )


def _run_cluster_umap(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    resolution = params.get("resolution", 1.0)
    min_dist = params.get("min_dist", 0.5)
    try:
        n_threads = max(1, int(params.get("n_threads", 8) or 8))
    except (TypeError, ValueError):
        n_threads = 8
    refine_with_igraph = bool(params.get("refine_with_igraph", False))

    if n_threads == 1:
        _run_scanpy_leiden(adata, resolution=resolution)
    elif patch_scanpy is not None:
        patched = False
        try:
            patch_scanpy()
            patched = True
            sc.tl.leiden(
                adata,
                resolution=resolution,
                backend="openmp",
                n_threads=n_threads,
                refine_with_igraph=refine_with_igraph,
                strict=True,
            )
        except Exception as e:
            print(f"Warning: openmp leiden failed, fallback to scanpy leiden: {e}")
            _run_scanpy_leiden(adata, resolution=resolution)
        finally:
            if patched and unpatch_scanpy is not None:
                try:
                    unpatch_scanpy()
                except Exception as e:
                    print(f"Warning: unpatch_scanpy failed: {e}")
    else:
        _run_scanpy_leiden(adata, resolution=resolution)

    print('Running UMAP...')
    sc.tl.umap(adata, min_dist=min_dist)
    return adata


def run_umap_clustering(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Run UMAP and clustering"""
    if "neighbors" not in adata.uns:
        # Backward compatibility for legacy projects where UMAP step still carried KNN params.
        if "n_neighbors" in params or "n_pcs" in params:
            n_neighbors = int(params.get("n_neighbors", 10))
            n_pcs = int(params.get("n_pcs", 40))
            sc.pp.neighbors(adata, n_neighbors=n_neighbors, n_pcs=n_pcs)
            adata.uns["knn_params"] = {"n_neighbors": n_neighbors, "n_pcs": n_pcs, "use_rep": None}
        else:
            raise ValueError("KNN graph not found. Please run neighbors step first.")

    adata = _run_cluster_umap(adata, params)

    # Rank genes
    # Check if backed - rank_genes_groups doesn't support sparse matrix on disk
    if adata.isbacked:
        print("Data is backed, using in-memory copy for rank_genes_groups")
        # Create minimal in-memory object for ranking
        # We need .X (expression) and .obs['leiden'] (groups)
        try:
            # Attempt to load X into memory. 
            # If dataset is huge, we might need a better strategy (e.g. subsampling), 
            # but for now assume it fits in RAM since we need it for DE analysis.
            X_mem = adata.X[:] 
            
            # Create temp AnnData
            adata_mem = ad.AnnData(X=X_mem, obs=adata.obs, var=adata.var)
            
            # Run DE on memory object
            sc.tl.rank_genes_groups(adata_mem, 'leiden', method='wilcoxon')
            
            # Copy results back to main object
            adata.uns['rank_genes_groups'] = adata_mem.uns['rank_genes_groups']
            
            # Clean up
            del adata_mem
            del X_mem
        except Exception as e:
            print(f"Error running rank_genes_groups on backed data: {e}")
            # Fallback to t-test which might be lighter or just skip? 
            # T-test also fails on backed. Skipping to avoid crash.
            pass
    else:
        sc.tl.rank_genes_groups(adata, 'leiden', method='wilcoxon')
    
    return adata
