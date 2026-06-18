import anndata as ad
import scanpy as sc
from typing import Dict, Any

def run_pca(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Run PCA"""
    n_comps = params.get("n_comps", 50)
    batch_correction = params.get("batch_correction", False)
    batch_key = params.get("batch_key", "batch")
    batch_method = params.get("batch_method", "combat")
    
    # Scale data
    # Set zero_center=False to avoid densifying sparse matrices
    # We also handle potential NaNs that might arise from zero-variance genes
    try:
        sc.pp.scale(adata, max_value=10, zero_center=False)
        
        # Check for NaNs after scaling
        import numpy as np
        if hasattr(adata.X, 'toarray'):
            # For sparse matrices, check if any data contains NaN
            if np.isnan(adata.X.data).any():
                print("Warning: NaNs detected in sparse matrix after scaling. Filling with 0.")
                adata.X.data = np.nan_to_num(adata.X.data)
        else:
            if np.isnan(adata.X).any():
                print("Warning: NaNs detected in dense matrix after scaling. Filling with 0.")
                adata.X = np.nan_to_num(adata.X)
                
    except Exception as e:
        print(f"Scaling failed or encountered issues: {e}")
    
    # Run PCA
    # Explicitly set use_highly_variable=True if it exists to reduce noise and potential NaN issues
    use_hvg = "highly_variable" in adata.var.columns
    sc.tl.pca(adata, svd_solver='arpack', n_comps=min(n_comps, adata.n_vars - 1), use_highly_variable=use_hvg)

    # Batch correction in PCA step (after PCA was computed)
    if batch_correction:
        if batch_key not in adata.obs.columns:
            print(f"Warning: Batch key '{batch_key}' not found in adata.obs; skipping batch correction.")
            return adata

        print(f"Applying batch correction in PCA step using {batch_method} on key '{batch_key}'")

        if batch_method == "harmony":
            try:
                sc.external.pp.harmony_integrate(
                    adata,
                    key=batch_key,
                    basis="X_pca",
                    adjusted_basis="X_pca_harmony",
                )
                # Use harmony-corrected PCs for downstream neighbors/UMAP.
                if "X_pca_harmony" in adata.obsm:
                    adata.obsm["X_pca"] = adata.obsm["X_pca_harmony"]
            except Exception as e:
                print(f"Warning: Harmony batch correction failed: {e}")
                print("Note: Harmony requires 'harmonypy' package. Install with: pip install harmonypy")
        elif batch_method == "combat":
            try:
                # Recompute PCA on Combat-corrected expression in the same PCA step.
                sc.pp.combat(adata, key=batch_key)
                sc.tl.pca(
                    adata,
                    svd_solver='arpack',
                    n_comps=min(n_comps, adata.n_vars - 1),
                    use_highly_variable=use_hvg,
                )
            except Exception as e:
                print(f"Warning: Combat batch correction failed: {e}")
        else:
            print(f"Warning: Batch method '{batch_method}' not implemented, skipping")

    return adata
