import anndata as ad
import scanpy as sc
from typing import Dict, Any

def run_normalization(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Run normalization and feature selection"""
    # Extract parameters
    target_sum = params.get("target_sum", 10000)
    log_transform = params.get("log_transform", True)
    hvg = params.get("hvg", True)
    min_mean = params.get("min_mean", 0.0125)
    max_mean = params.get("max_mean", 3)
    min_disp = params.get("min_disp", 0.5)
    
    # Normalize
    sc.pp.normalize_total(adata, target_sum=target_sum)
    
    # Log transform
    if log_transform:
        sc.pp.log1p(adata)
    
    # Highly variable genes
    if hvg:
        sc.pp.highly_variable_genes(
            adata,
            min_mean=min_mean,
            max_mean=max_mean,
            min_disp=min_disp
        )
    
    return adata
