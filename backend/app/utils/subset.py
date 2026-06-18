import anndata as ad
from typing import Dict, Any, List, Optional
import logging
import numpy as np

logger = logging.getLogger(__name__)

def apply_subset(adata: ad.AnnData, filters: Optional[Dict[str, Any]] = None) -> ad.AnnData:
    """
    Apply filters to AnnData object and return a view.
    Ensures single-level indexing to support backed objects.
    """
    if not filters:
        return adata
    
    mask = get_subset_mask(adata, filters)
    return adata[mask]

def get_subset_mask(adata: ad.AnnData, filters: Optional[Dict[str, Any]] = None) -> List[bool]:
    """
    Get boolean mask for filters.
    Returns list of booleans where True means "selected".
    """
    if not filters:
        return [True] * adata.n_obs
        
    mask = np.ones(adata.n_obs, dtype=bool)
    
    categorical_filters = filters.get("categorical", {})
    if categorical_filters:
        for col, values in categorical_filters.items():
            if col not in adata.obs.columns:
                continue
            if isinstance(values, list) and values:
                # Update mask
                mask = mask & adata.obs[col].isin(values).values
                
    numerical_filters = filters.get("numerical", {})
    if numerical_filters:
        for col, range_val in numerical_filters.items():
            if col not in adata.obs.columns:
                continue
            
            min_val = range_val.get("min")
            max_val = range_val.get("max")
            
            if min_val is not None:
                mask = mask & (adata.obs[col].values >= float(min_val))
            if max_val is not None:
                mask = mask & (adata.obs[col].values <= float(max_val))
                
    return mask.tolist()
