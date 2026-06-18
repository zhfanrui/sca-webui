import anndata as ad


def detect_species(adata: ad.AnnData) -> str:
    """Heuristic species detection based on gene naming patterns."""
    genes = adata.var_names[:1000]
    if len(genes) == 0:
        return "unknown"

    caps_count = sum(1 for g in genes if str(g).isupper())
    if caps_count > len(genes) * 0.7:
        return "human"

    mouse_pattern_count = sum(1 for g in genes if str(g).istitle())
    if mouse_pattern_count > len(genes) * 0.7:
        return "mouse"

    return "unknown"
