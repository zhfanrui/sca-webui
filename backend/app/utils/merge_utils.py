"""
Utilities for merging multiple AnnData objects from different projects.
"""
import anndata as ad
import numpy as np
import pandas as pd
from typing import List, Dict, Any, Optional
from pathlib import Path


def merge_anndata_objects(
    adata_list: List[ad.AnnData],
    batch_categories: List[str],
    batch_key: str = "batch",
    join: str = "inner",
    label: str = "batch",
    index_unique: Optional[str] = None
) -> ad.AnnData:
    """
    Merge multiple AnnData objects with batch tracking.
    
    Parameters
    ----------
    adata_list : List[ad.AnnData]
        List of AnnData objects to merge
    batch_categories : List[str]
        List of batch labels for each AnnData object (e.g., project names)
    batch_key : str
        Name of the column in obs to store batch information
    join : str
        How to handle genes: 'inner' (intersection) or 'outer' (union)
    label : str
        Prefix for batch labels
    index_unique : Optional[str]
        Separator for making cell indices unique. None keeps original barcodes
        unchanged, even when duplicates exist.
        
    Returns
    -------
    ad.AnnData
        Merged AnnData object with batch key
    """
    if len(adata_list) != len(batch_categories):
        raise ValueError("Number of AnnData objects must match number of batch categories")
    
    if len(adata_list) == 0:
        raise ValueError("Must provide at least one AnnData object")
    
    # Add batch key to each AnnData object
    for i, adata in enumerate(adata_list):
        adata.obs[batch_key] = batch_categories[i]
    
    # Concatenate all AnnData objects
    merged = ad.concat(
        adata_list,
        join=join,
        label=label,
        keys=batch_categories,
        index_unique=index_unique,
        merge="same"  # Only merge .uns entries that are the same
    )
    
    # Ensure batch_key is categorical
    merged.obs[batch_key] = merged.obs[batch_key].astype('category')
    
    return merged


def validate_merge_compatibility(adata_list: List[ad.AnnData]) -> Dict[str, Any]:
    """
    Validate that AnnData objects can be merged and return compatibility info.
    
    Parameters
    ----------
    adata_list : List[ad.AnnData]
        List of AnnData objects to validate
        
    Returns
    -------
    dict
        Compatibility information including:
        - compatible: bool
        - n_common_genes: int
        - n_total_genes: int
        - warnings: List[str]
    """
    if len(adata_list) < 2:
        return {
            "compatible": True,
            "n_common_genes": adata_list[0].n_vars if adata_list else 0,
            "n_total_genes": adata_list[0].n_vars if adata_list else 0,
            "warnings": []
        }
    
    warnings = []
    
    # Get gene sets
    gene_sets = [set(adata.var_names) for adata in adata_list]
    common_genes = set.intersection(*gene_sets)
    all_genes = set.union(*gene_sets)
    
    # Check for low overlap
    overlap_ratio = len(common_genes) / len(all_genes) if all_genes else 0
    if overlap_ratio < 0.5:
        warnings.append(
            f"Low gene overlap: only {len(common_genes)} genes common across all datasets "
            f"({overlap_ratio*100:.1f}% of total {len(all_genes)} genes)"
        )
    
    # Check for very different sizes
    n_cells = [adata.n_obs for adata in adata_list]
    if max(n_cells) > 10 * min(n_cells):
        warnings.append(
            f"Large size imbalance: datasets range from {min(n_cells)} to {max(n_cells)} cells"
        )
    
    return {
        "compatible": True,  # We can always merge, but may have warnings
        "n_common_genes": len(common_genes),
        "n_total_genes": len(all_genes),
        "overlap_ratio": overlap_ratio,
        "warnings": warnings
    }
