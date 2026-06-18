import anndata as ad
import scanpy as sc
from typing import Dict, Any
import re
import numpy as np

def resolve_mt_prefix(adata: ad.AnnData, mt_prefix: str) -> str:
    """Auto-adjust mitochondrial prefix for common human/mouse naming."""
    var_names = adata.var_names.astype(str)
    if mt_prefix == "MT-":
        has_upper = var_names.str.startswith("MT-").any()
        has_lower = var_names.str.startswith("mt-").any()
        if not has_upper and has_lower:
            return "mt-"
    return mt_prefix


def _apply_gene_regex_filter(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    pattern = str(params.get("gene_regex", "") or "").strip()
    if not pattern:
        return adata

    mode = str(params.get("gene_regex_mode", "exclude") or "exclude").strip().lower()
    ignore_case = bool(params.get("gene_regex_ignore_case", True))
    flags = re.IGNORECASE if ignore_case else 0
    try:
        regex = re.compile(pattern, flags)
    except re.error as e:
        raise ValueError(f"Invalid gene regex: {e}")

    matched = np.array([bool(regex.search(str(g))) for g in adata.var_names], dtype=bool)
    keep = matched if mode == "include" else ~matched
    n_keep = int(keep.sum())
    if n_keep == 0:
        raise ValueError("Gene regex filter removed all genes")
    if n_keep == adata.n_vars:
        return adata
    return adata[:, keep].copy()

def run_qc(adata: ad.AnnData, params: Dict[str, Any]) -> ad.AnnData:
    """Run QC and preprocessing"""
    # Extract parameters
    min_cells = params.get("min_cells", 3)
    min_genes = params.get("min_genes", 200)
    mt_prefix = resolve_mt_prefix(adata, params.get("mt_prefix", "MT-"))
    max_genes = params.get("max_genes", 2500)
    max_mt_percent = params.get("max_mt_percent", 5)
    
    # Make var names unique
    adata.var_names_make_unique()
    
    # Basic filtering
    sc.pp.filter_cells(adata, min_genes=min_genes)
    sc.pp.filter_genes(adata, min_cells=min_cells)
    adata = _apply_gene_regex_filter(adata, params)
    
    # Calculate mitochondrial percentage
    adata.var["mt"] = adata.var_names.str.startswith(mt_prefix)
    sc.pp.calculate_qc_metrics(
        adata, 
        qc_vars=["mt"], 
        percent_top=None, 
        log1p=False, 
        inplace=True
    )
    
    # Filter by max genes and mitochondrial percentage
    adata = adata[adata.obs.n_genes_by_counts < max_genes, :]
    adata = adata[adata.obs.pct_counts_mt < max_mt_percent, :]
    
    return adata
