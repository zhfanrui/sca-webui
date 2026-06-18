from fastapi import APIRouter, HTTPException
from typing import Dict, Any, List, Optional, Literal, Tuple
import scanpy as sc
import pandas as pd
import numpy as np
from pydantic import BaseModel
from scipy.spatial import cKDTree
from app.services.project_service import project_service
from app.utils.file_handlers import read_adata, get_adata_path
from app.utils.species import detect_species
from app.utils.subset import get_subset_mask

router = APIRouter()


class DifferentialRequest(BaseModel):
    subset_column: str
    subset_values: List[str] = []
    loop_subset_groups: bool = False
    groupby_column: str
    group_a: str
    group_b: Optional[str] = "rest"
    n_top: int = 20
    all_genes: bool = False
    method: str = "wilcoxon"


class EnrichmentRequest(BaseModel):
    genes: Optional[List[str]] = None
    genes_by_group: Optional[Dict[str, List[str]]] = None
    gene_sets: Optional[List[str]] = None
    top_terms: int = 15
    adjusted_p_cutoff: float = 0.05
    min_genes: int = 5
    return_all_terms: bool = False


class SpatialProximityRequest(BaseModel):
    cell_label_column: Optional[str] = None
    groupby_column: Optional[str] = None
    neighbor_mode: Literal["knn", "radius", "both"] = "both"
    k: int = 6
    radius: Optional[float] = None
    metrics: List[Literal["nn_freq", "mean_nn_dist", "enrichment"]] = ["nn_freq", "mean_nn_dist", "enrichment"]
    include_directed: bool = True
    include_undirected: bool = True
    min_cells_per_type: int = 20
    top_n_pairs: int = 30
    filters: Optional[Dict[str, Any]] = None

COMMON_MARKERS = {
    "human": {
        "T Cells": ["CD3E", "CD3D", "CD3G", "CD4", "CD8A", "CD8B"],
        "B Cells": ["MS4A1", "CD79A", "CD79B", "CD19"],
        "Monocytes/Macrophages": ["CD14", "LYZ", "FCGR3A", "MS4A7", "CST3"],
        "NK Cells": ["NCAM1", "KLRB1", "GNLY", "PRF1", "GZMB"],
        "DC Cells": ["FCER1A", "CLEC10A", "HLA-DPA1", "CPVL"],
        "Plasma Cells": ["MZB1", "JCHAIN", "IGKC", "IGHG1"],
        "Platelets": ["PPBP", "GNG11", "PF4", "SDPR"],
        "Erythrocytes": ["HBB", "HBA1", "HBA2"]
    },
    "mouse": {
        "T Cells": ["Cd3e", "Cd3d", "Cd3g", "Cd4", "Cd8a", "Cd8b"],
        "B Cells": ["Ms4a1", "Cd79a", "Cd79b", "Cd19"],
        "Monocytes/Macrophages": ["Cd14", "Lyz2", "Fcgr3", "Ms4a7", "Cst3"],
        "NK Cells": ["Ncam1", "Klrb1c", "Gnly", "Prf1", "Gzmb"],
        "DC Cells": ["Fcer1a", "Clec10a", "H2-Ab1", "Cpvl"],
        "Plasma Cells": ["Mzb1", "Jchain", "Igkc", "Ighg1"],
        "Platelets": ["Ppbp", "Gng11", "Pf4", "Sdpr"],
        "Erythrocytes": ["Hbb-bs", "Hba-a1", "Hba-a2"]
    }
}

@router.get("/{project_id}/markers/species")
async def get_species_markers(project_id: str):
    """Detect species and return relevant marker sets"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")
        
    adata = read_adata(str(adata_path), backed='r')
    species = detect_species(adata)
    if project.species != species:
        project.species = species
        project_service.update_project(project)
    
    markers = COMMON_MARKERS.get(species, {})
    
    # Filter markers to only those present in the dataset
    dataset_genes = set(adata.var_names)
    filtered_markers = {}
    for cell_type, gene_list in markers.items():
        present = [g for g in gene_list if g in dataset_genes]
        if present:
            filtered_markers[cell_type] = present
            
    return {
        "species": species,
        "markers": filtered_markers
    }

@router.get("/{project_id}/markers/cluster")
async def get_cluster_markers(project_id: str, n_top: int = 10):
    """Get top clusters markers from rank_genes_groups"""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    
    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")
        
    adata = read_adata(str(adata_path), backed='r')
    
    if "rank_genes_groups" not in adata.uns:
        # If not computed, try to compute it quickly on leiden
        if "leiden" in adata.obs:
            if adata.isbacked:
                adata = adata.to_memory()
            sc.tl.rank_genes_groups(adata, "leiden", method="wilcoxon")
        else:
            return {"markers": []}
            
    result = adata.uns["rank_genes_groups"]
    groups = result["names"].dtype.names
    
    markers_dict = {}
    for group in groups:
        genes = result["names"][group][:n_top].tolist()
        scores = result["scores"][group][:n_top].tolist()
        logfoldchanges = result["logfoldchanges"][group][:n_top].tolist()
        pvals_adj = result["pvals_adj"][group][:n_top].tolist()
        
        group_markers = []
        for i in range(len(genes)):
            group_markers.append({
                "gene": str(genes[i]),
                "score": float(scores[i]),
                "logfc": float(logfoldchanges[i]),
                "pval_adj": float(pvals_adj[i])
            })
        markers_dict[str(group)] = group_markers
        
    return {"markers": markers_dict}


def _to_safe_float(v: Any) -> Optional[float]:
    try:
        f = float(v)
    except Exception:
        return None
    return f if np.isfinite(f) else None


def _normalize_genes(raw_genes: Optional[List[str]], min_genes: int) -> List[str]:
    unique: List[str] = []
    seen = set()
    for gene in raw_genes or []:
        g = str(gene).strip()
        if not g:
            continue
        key = g.upper()
        if key in seen:
            continue
        seen.add(key)
        unique.append(g)
    if len(unique) < min_genes:
        raise ValueError(f"At least {min_genes} non-empty genes are required")
    return unique


def _extract_enrichment_terms(df: pd.DataFrame, top_terms: Optional[int], adjusted_p_cutoff: float) -> List[Dict[str, Any]]:
    if df is None or df.empty:
        return []

    frame = df.copy()
    if "Adjusted P-value" in frame.columns:
        frame = frame[frame["Adjusted P-value"] <= adjusted_p_cutoff]
    sort_cols = [c for c in ["Adjusted P-value", "P-value"] if c in frame.columns]
    if sort_cols:
        frame = frame.sort_values(by=sort_cols, ascending=True)
    if top_terms is not None:
        frame = frame.head(max(1, int(top_terms)))

    terms: List[Dict[str, Any]] = []
    for _, row in frame.iterrows():
        genes_field = row.get("Genes", "")
        if isinstance(genes_field, str):
            genes = [g.strip() for g in genes_field.replace(";", ",").split(",") if g.strip()]
        elif isinstance(genes_field, (list, tuple)):
            genes = [str(g).strip() for g in genes_field if str(g).strip()]
        else:
            genes = []

        terms.append({
            "term": str(row.get("Term", "")),
            "gene_set": str(row.get("Gene_set", "")),
            "pval": _to_safe_float(row.get("P-value")),
            "pval_adj": _to_safe_float(row.get("Adjusted P-value")),
            "combined_score": _to_safe_float(row.get("Combined Score")),
            "odds_ratio": _to_safe_float(row.get("Odds Ratio")),
            "overlap": str(row.get("Overlap", "")),
            "genes": genes,
        })
    return terms


def _run_enrichr_one(
    genes: List[str],
    gene_sets: List[str],
    organism: str,
    top_terms: Optional[int],
    adjusted_p_cutoff: float,
) -> List[Dict[str, Any]]:
    try:
        import gseapy as gp
    except Exception as e:
        raise RuntimeError("gseapy is required for enrichment. Please install backend dependencies.") from e

    enr = gp.enrichr(
        gene_list=genes,
        gene_sets=gene_sets,
        organism=organism,
        outdir=None,
        no_plot=True,
        cutoff=adjusted_p_cutoff,
    )

    results_df = getattr(enr, "results", None)
    if results_df is None:
        return []
    return _extract_enrichment_terms(results_df, top_terms=top_terms, adjusted_p_cutoff=adjusted_p_cutoff)


def _resolve_auto_gene_sets(species: str, available: Optional[set]) -> List[str]:
    """
    Pick one available library from each family (GO/KEGG/Reactome).
    If available is unknown, return modern defaults.
    """
    species = str(species or "human").lower()
    families: List[List[str]] = []
    if species == "mouse":
        families = [
            ["GO_Biological_Process_2023", "GO_Biological_Process_2021", "GO_Biological_Process_2018"],
            ["KEGG_2021_Mouse", "KEGG_2019_Mouse", "KEGG_2016"],
            ["Reactome_2022", "Reactome_2016"],
        ]
    else:
        families = [
            ["GO_Biological_Process_2023", "GO_Biological_Process_2021", "GO_Biological_Process_2018"],
            ["KEGG_2021_Human", "KEGG_2019_Human", "KEGG_2016"],
            ["Reactome_2022", "Reactome_2016"],
        ]

    if available is None:
        return [family[0] for family in families]

    selected: List[str] = []
    for family in families:
        picked = next((lib for lib in family if lib in available), None)
        if picked:
            selected.append(picked)
    return selected


def _coerce_positive_radius(value: Optional[float]) -> Optional[float]:
    if value is None:
        return None
    try:
        x = float(value)
    except Exception:
        return None
    if not np.isfinite(x) or x <= 0:
        return None
    return x


def _pick_default_obs_column(obs: pd.DataFrame, preferred: List[str]) -> Optional[str]:
    cols = [str(c) for c in obs.columns]
    for name in preferred:
        if name in cols:
            return name
    for col in cols:
        if not pd.api.types.is_numeric_dtype(obs[col]):
            return col
    return cols[0] if cols else None


def _estimate_radius(coords: np.ndarray) -> Optional[float]:
    if coords.shape[0] < 2:
        return None
    tree = cKDTree(coords)
    dists, _ = tree.query(coords, k=min(2, coords.shape[0]))
    if np.ndim(dists) == 1:
        return None
    nn = dists[:, 1]
    nn = nn[np.isfinite(nn) & (nn > 0)]
    if nn.size == 0:
        return None
    return float(np.median(nn))


def _build_edges_knn(coords: np.ndarray, k: int) -> List[Tuple[int, int, float]]:
    n = int(coords.shape[0])
    if n < 2:
        return []
    k_eff = max(1, min(int(k), n - 1))
    tree = cKDTree(coords)
    dists, idx = tree.query(coords, k=k_eff + 1)
    if np.ndim(dists) == 1:
        dists = dists[:, None]
    if np.ndim(idx) == 1:
        idx = idx[:, None]
    edges: List[Tuple[int, int, float]] = []
    for i in range(n):
        for j_pos in range(1, idx.shape[1]):
            j = int(idx[i, j_pos])
            if j < 0 or j >= n or j == i:
                continue
            d = float(dists[i, j_pos])
            if not np.isfinite(d):
                continue
            edges.append((i, j, d))
    return edges


def _build_edges_radius(coords: np.ndarray, radius: float) -> List[Tuple[int, int, float]]:
    n = int(coords.shape[0])
    if n < 2:
        return []
    r = float(radius)
    if not np.isfinite(r) or r <= 0:
        return []
    tree = cKDTree(coords)
    neighbor_ids = tree.query_ball_point(coords, r=r)
    edges: List[Tuple[int, int, float]] = []
    for i, js in enumerate(neighbor_ids):
        if not js:
            continue
        for j in js:
            j = int(j)
            if j == i or j < 0 or j >= n:
                continue
            d = float(np.linalg.norm(coords[i] - coords[j]))
            if np.isfinite(d):
                edges.append((i, j, d))
    return edges


def _compute_proximity_rows(
    labels: List[str],
    edges: List[Tuple[int, int, float]],
    mode: str,
    metrics: List[str],
    include_directed: bool,
    include_undirected: bool,
) -> Dict[str, Any]:
    label_counts = pd.Series(labels).value_counts().to_dict()
    n_cells = len(labels)
    out_rows_directed: List[Dict[str, Any]] = []
    out_rows_undirected: List[Dict[str, Any]] = []
    matrices: Dict[str, Any] = {}

    if len(edges) == 0:
        return {
            "rows_directed": out_rows_directed,
            "rows_undirected": out_rows_undirected,
            "matrices": matrices,
            "n_edges": 0,
        }

    pair_counts: Dict[Tuple[str, str], int] = {}
    pair_dist_sum: Dict[Tuple[str, str], float] = {}
    source_totals: Dict[str, int] = {}
    target_totals: Dict[str, int] = {}
    for i, j, d in edges:
        s = labels[i]
        t = labels[j]
        key = (s, t)
        pair_counts[key] = pair_counts.get(key, 0) + 1
        pair_dist_sum[key] = pair_dist_sum.get(key, 0.0) + float(d)
        source_totals[s] = source_totals.get(s, 0) + 1
        target_totals[t] = target_totals.get(t, 0) + 1

    total_edges = float(sum(pair_counts.values()))
    label_probs = {k: (float(v) / float(n_cells)) for k, v in label_counts.items()}

    directed_by_metric: Dict[str, Dict[str, Dict[str, Optional[float]]]] = {}
    if include_directed:
        for metric in metrics:
            directed_by_metric[metric] = {}
            for (s, t), count in pair_counts.items():
                val: Optional[float] = None
                if metric == "nn_freq":
                    # Directed NN frequency is normalized by target totals so
                    # values are less sensitive to target class-size variation.
                    denom = float(target_totals.get(t, 0))
                    val = (float(count) / denom) if denom > 0 else None
                elif metric == "mean_nn_dist":
                    val = float(pair_dist_sum[(s, t)]) / float(count) if count > 0 else None
                elif metric == "enrichment":
                    p_obs = float(count) / total_edges if total_edges > 0 else 0.0
                    p_exp = float(label_probs.get(s, 0.0)) * float(label_probs.get(t, 0.0))
                    val = (p_obs / p_exp) if p_exp > 0 else None
                directed_by_metric[metric].setdefault(s, {})[t] = val
                out_rows_directed.append({
                    "mode": mode,
                    "metric": metric,
                    "direction": "directed",
                    "source": s,
                    "target": t,
                    "count": int(count),
                    "value": val,
                })

    if include_undirected:
        undirected_counts: Dict[Tuple[str, str], int] = {}
        undirected_dist_sum: Dict[Tuple[str, str], float] = {}
        for (s, t), count in pair_counts.items():
            key = tuple(sorted([s, t]))
            undirected_counts[key] = undirected_counts.get(key, 0) + count
            undirected_dist_sum[key] = undirected_dist_sum.get(key, 0.0) + pair_dist_sum.get((s, t), 0.0)

        undirected_total = float(sum(undirected_counts.values()))
        undirected_by_metric: Dict[str, Dict[str, Dict[str, Optional[float]]]] = {}
        for metric in metrics:
            undirected_by_metric[metric] = {}
            for (a, b), count in undirected_counts.items():
                val: Optional[float] = None
                if metric == "nn_freq":
                    val = (float(count) / undirected_total) if undirected_total > 0 else None
                elif metric == "mean_nn_dist":
                    val = float(undirected_dist_sum[(a, b)]) / float(count) if count > 0 else None
                elif metric == "enrichment":
                    p_obs = float(count) / undirected_total if undirected_total > 0 else 0.0
                    p_a = float(label_probs.get(a, 0.0))
                    p_b = float(label_probs.get(b, 0.0))
                    p_exp = (p_a * p_a) if a == b else (2.0 * p_a * p_b)
                    val = (p_obs / p_exp) if p_exp > 0 else None
                undirected_by_metric[metric].setdefault(a, {})[b] = val
                undirected_by_metric[metric].setdefault(b, {})[a] = val
                out_rows_undirected.append({
                    "mode": mode,
                    "metric": metric,
                    "direction": "undirected",
                    "source": a,
                    "target": b,
                    "count": int(count),
                    "value": val,
                })
        matrices["undirected"] = undirected_by_metric

    if include_directed:
        matrices["directed"] = directed_by_metric

    return {
        "rows_directed": out_rows_directed,
        "rows_undirected": out_rows_undirected,
        "matrices": matrices,
        "n_edges": int(total_edges),
    }


def _build_network_payload(
    labels: List[str],
    coords: np.ndarray,
    rows_undirected: List[Dict[str, Any]],
    rows_directed: List[Dict[str, Any]],
    metric_priority: List[str],
) -> Dict[str, Any]:
    lab_ser = pd.Series(labels)
    counts = lab_ser.value_counts()
    nodes = []
    for label, count in counts.items():
        mask = lab_ser == label
        c = coords[mask.to_numpy()]
        x = float(np.mean(c[:, 0])) if c.size > 0 else 0.0
        y = float(np.mean(c[:, 1])) if c.size > 0 else 0.0
        nodes.append({
            "id": str(label),
            "label": str(label),
            "count": int(count),
            "x": x,
            "y": y,
            "size": float(np.log1p(count)),
        })

    preferred = next((m for m in metric_priority if m in {"enrichment", "nn_freq", "mean_nn_dist"}), "enrichment")
    candidate = [r for r in rows_undirected if str(r.get("metric")) == preferred and r.get("value") is not None]
    if len(candidate) == 0:
        candidate = [r for r in rows_directed if str(r.get("metric")) == preferred and r.get("value") is not None]
    edges = sorted(candidate, key=lambda r: float(r.get("value") or -np.inf), reverse=True)
    edges = edges[:120]
    return {
        "primary_metric": preferred,
        "nodes": nodes,
        "edges": edges,
    }


@router.post("/{project_id}/markers/differential")
async def run_differential_markers(project_id: str, request: DifferentialRequest):
    """Run differential expression on subset(A) and compare groups from B."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")

    adata = read_adata(str(adata_path), backed='r')
    if adata.isbacked:
        adata = adata.to_memory()

    subset_column = str(request.subset_column).strip()
    groupby_column = str(request.groupby_column).strip()
    group_a = str(request.group_a).strip()
    group_b = "rest" if request.group_b in [None, "", "rest"] else str(request.group_b).strip()
    n_top = max(1, min(int(request.n_top), 200))
    all_genes = bool(request.all_genes)
    method = str(request.method or "wilcoxon")

    if subset_column not in adata.obs.columns:
        raise HTTPException(status_code=400, detail=f"subset_column '{subset_column}' not found in obs")
    if groupby_column not in adata.obs.columns:
        raise HTTPException(status_code=400, detail=f"groupby_column '{groupby_column}' not found in obs")
    if not group_a:
        raise HTTPException(status_code=400, detail="group_a is required")

    subset_series_all = adata.obs[subset_column].astype(str)
    all_subset_groups = sorted(subset_series_all.unique().tolist())
    subset_values = [str(v) for v in (request.subset_values or []) if str(v).strip() != ""]
    if len(subset_values) == 0:
        subset_values = all_subset_groups

    def _run_one(adata_sub):
        if adata_sub.n_obs < 3:
            raise ValueError("Subset too small for differential expression")

        group_series = adata_sub.obs[groupby_column].astype(str)
        unique_groups = sorted(group_series.unique().tolist())
        if group_a not in unique_groups:
            raise ValueError(f"group_a '{group_a}' not found in subset")
        if group_b != "rest" and group_b not in unique_groups:
            raise ValueError(f"group_b '{group_b}' not found in subset")
        if group_b != "rest" and group_b == group_a:
            raise ValueError("group_a and group_b must be different")

        sc.tl.rank_genes_groups(
            adata_sub,
            groupby=groupby_column,
            groups=[group_a],
            reference=group_b,
            method=method,
        )
        result = adata_sub.uns.get("rank_genes_groups")
        if not result or "names" not in result:
            raise ValueError("rank_genes_groups result not available")

        all_names = result["names"][group_a]
        limit = len(all_names) if all_genes else n_top
        names = all_names[:limit].tolist()
        scores = result.get("scores", {})[group_a][:limit].tolist() if "scores" in result else [None] * len(names)
        logfc = result.get("logfoldchanges", {})[group_a][:limit].tolist() if "logfoldchanges" in result else [None] * len(names)
        pvals_adj = result.get("pvals_adj", {})[group_a][:limit].tolist() if "pvals_adj" in result else [None] * len(names)

        markers = []
        for i, gene in enumerate(names):
            markers.append({
                "gene": str(gene),
                "score": _to_safe_float(scores[i]) if i < len(scores) else None,
                "logfc": _to_safe_float(logfc[i]) if i < len(logfc) else None,
                "pval_adj": _to_safe_float(pvals_adj[i]) if i < len(pvals_adj) else None,
            })

        group_counts = group_series.value_counts().to_dict()
        group_counts = {str(k): int(v) for k, v in group_counts.items()}
        return {
            "n_cells": int(adata_sub.n_obs),
            "available_groups": unique_groups,
            "group_counts": group_counts,
            "markers": markers,
            "n_markers": len(markers),
        }

    if request.loop_subset_groups:
        loop_results: Dict[str, Any] = {}
        warnings: List[str] = []
        for subset_value in subset_values:
            mask = subset_series_all == str(subset_value)
            adata_sub = adata[mask].copy()
            try:
                loop_results[str(subset_value)] = _run_one(adata_sub)
            except Exception as e:
                warnings.append(f"{subset_value}: {e}")

        if len(loop_results) == 0:
            raise HTTPException(status_code=400, detail="No subset groups could run DE")

        return {
            "mode": "loop_subset_groups",
            "subset": {
                "column": subset_column,
                "values": subset_values,
                "n_groups_run": len(loop_results),
            },
            "comparison": {
                "groupby_column": groupby_column,
                "group_a": group_a,
                "group_b": group_b,
                "method": method,
                "all_genes": all_genes,
            },
            "results": loop_results,
            "warnings": warnings,
        }

    subset_mask = subset_series_all.isin(subset_values)
    adata_sub = adata[subset_mask].copy()
    try:
        one = _run_one(adata_sub)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to run differential expression: {e}")

    return {
        "mode": "combined_subset",
        "subset": {
            "column": subset_column,
            "values": subset_values,
            "n_cells": one["n_cells"],
        },
        "comparison": {
            "groupby_column": groupby_column,
            "group_a": group_a,
            "group_b": group_b,
            "method": method,
            "all_genes": all_genes,
            "available_groups": one["available_groups"],
            "group_counts": one["group_counts"],
        },
        "markers": one["markers"],
        "n_markers": one["n_markers"],
    }


@router.post("/{project_id}/markers/enrichment")
async def run_functional_enrichment(project_id: str, request: EnrichmentRequest):
    """Run enrichment analysis from DE gene lists (single or grouped)."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    species = str(project.species or "unknown").lower()
    organism = "Mouse" if species == "mouse" else "Human"
    warnings: List[str] = []

    available_gene_sets: Optional[set] = None
    try:
        import gseapy as gp
        available_gene_sets = set(gp.get_library_name(organism=organism))
    except Exception:
        # Keep running; _run_enrichr_one will still report import/runtime errors clearly.
        available_gene_sets = None

    if request.gene_sets and len(request.gene_sets) > 0:
        requested_gene_sets = [str(gs).strip() for gs in request.gene_sets if str(gs).strip()]
        if available_gene_sets is not None:
            missing = [gs for gs in requested_gene_sets if gs not in available_gene_sets]
            gene_sets = [gs for gs in requested_gene_sets if gs in available_gene_sets]
            if missing:
                warnings.append(f"Unavailable libraries skipped: {', '.join(missing)}")
        else:
            gene_sets = requested_gene_sets
    else:
        gene_sets = _resolve_auto_gene_sets(species=species, available=available_gene_sets)

    if len(gene_sets) == 0:
        hint = ""
        if available_gene_sets:
            preview = sorted(list(available_gene_sets))[:20]
            hint = f" Available examples: {', '.join(preview)}"
        raise HTTPException(status_code=400, detail=f"No usable enrichment libraries found for organism '{organism}'.{hint}")

    top_terms = max(1, min(int(request.top_terms or 15), 100))
    top_terms_or_none: Optional[int] = None if request.return_all_terms else top_terms
    adjusted_p_cutoff = float(request.adjusted_p_cutoff or 0.05)
    adjusted_p_cutoff = min(max(adjusted_p_cutoff, 1e-12), 1.0)
    min_genes = max(2, min(int(request.min_genes or 5), 100))

    has_single = bool(request.genes)
    has_grouped = bool(request.genes_by_group)
    if has_single == has_grouped:
        raise HTTPException(status_code=400, detail="Provide either genes or genes_by_group")

    if has_single:
        try:
            genes = _normalize_genes(request.genes, min_genes=min_genes)
            terms = _run_enrichr_one(
                genes=genes,
                gene_sets=gene_sets,
                organism=organism,
                top_terms=top_terms_or_none,
                adjusted_p_cutoff=adjusted_p_cutoff,
            )
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed enrichment: {e}")

        return {
            "mode": "single",
            "settings": {
                "organism": organism,
                "gene_sets": gene_sets,
                "top_terms": top_terms,
                "adjusted_p_cutoff": adjusted_p_cutoff,
                "min_genes": min_genes,
            },
            "input": {
                "n_genes": len(genes),
            },
            "terms": terms,
            "n_terms": len(terms),
            "warnings": warnings,
        }

    grouped_results: Dict[str, Any] = {}
    for group_name, raw_genes in (request.genes_by_group or {}).items():
        key = str(group_name)
        try:
            genes = _normalize_genes(raw_genes, min_genes=min_genes)
            terms = _run_enrichr_one(
                genes=genes,
                gene_sets=gene_sets,
                organism=organism,
                top_terms=top_terms_or_none,
                adjusted_p_cutoff=adjusted_p_cutoff,
            )
            grouped_results[key] = {
                "n_genes": len(genes),
                "terms": terms,
                "n_terms": len(terms),
            }
        except Exception as e:
            warnings.append(f"{key}: {e}")

    if len(grouped_results) == 0:
        raise HTTPException(status_code=400, detail="No groups could complete enrichment")

    return {
        "mode": "grouped",
        "settings": {
            "organism": organism,
            "gene_sets": gene_sets,
            "top_terms": top_terms,
            "adjusted_p_cutoff": adjusted_p_cutoff,
            "min_genes": min_genes,
        },
        "results": grouped_results,
        "warnings": warnings,
    }


@router.post("/{project_id}/markers/spatial-proximity")
async def run_spatial_proximity(project_id: str, request: SpatialProximityRequest):
    """Run spatial proximity analysis on spatial coordinates."""
    project = project_service.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    adata_path = get_adata_path(project_id, project)
    if not adata_path or not adata_path.exists():
        raise HTTPException(status_code=404, detail="Data not found")

    adata = read_adata(str(adata_path), backed='r')
    if adata.isbacked:
        adata = adata.to_memory()

    if "spatial" not in adata.obsm:
        raise HTTPException(status_code=400, detail="Spatial coordinates not found in adata.obsm['spatial']")
    coords = np.asarray(adata.obsm["spatial"])
    if coords.ndim != 2 or coords.shape[1] < 2:
        raise HTTPException(status_code=400, detail="Spatial coordinates must be shape (n_cells, >=2)")
    coords = coords[:, :2].astype(float, copy=False)

    filters = request.filters or {}
    if filters:
        mask = np.array(get_subset_mask(adata, filters), dtype=bool)
        adata = adata[mask].copy()
        coords = coords[mask]

    if adata.n_obs < 2:
        raise HTTPException(status_code=400, detail="Not enough cells after filtering for proximity analysis")

    cell_label_column = str(request.cell_label_column or "").strip()
    if not cell_label_column:
        picked = _pick_default_obs_column(adata.obs, ["cell_type", "leiden"])
        if not picked:
            raise HTTPException(status_code=400, detail="No suitable obs column found for cell labels")
        cell_label_column = picked
    if cell_label_column not in adata.obs.columns:
        raise HTTPException(status_code=400, detail=f"cell_label_column '{cell_label_column}' not found in obs")

    groupby_column = str(request.groupby_column or "").strip()
    if not groupby_column:
        cols = [str(c) for c in adata.obs.columns]
        groupby_column = "sample" if "sample" in cols else ("batch" if "batch" in cols else "")
    if groupby_column and groupby_column not in adata.obs.columns:
        raise HTTPException(status_code=400, detail=f"groupby_column '{groupby_column}' not found in obs")

    metrics = [str(m) for m in (request.metrics or []) if str(m) in {"nn_freq", "mean_nn_dist", "enrichment"}]
    if len(metrics) == 0:
        metrics = ["nn_freq", "mean_nn_dist", "enrichment"]
    include_directed = bool(request.include_directed)
    include_undirected = bool(request.include_undirected)
    if not include_directed and not include_undirected:
        raise HTTPException(status_code=400, detail="At least one of include_directed/include_undirected must be true")

    neighbor_mode = str(request.neighbor_mode or "both")
    k = max(1, min(int(request.k), 50))
    min_cells_per_type = max(1, min(int(request.min_cells_per_type), 100000))
    top_n_pairs = max(1, min(int(request.top_n_pairs), 500))

    warnings: List[str] = []
    group_keys: List[str]
    if groupby_column:
        group_keys = sorted(adata.obs[groupby_column].astype(str).unique().tolist())
    else:
        group_keys = ["all"]

    groups_payload: Dict[str, Any] = {}
    estimated_radii: Dict[str, Optional[float]] = {}

    for g in group_keys:
        group_mask = (adata.obs[groupby_column].astype(str) == g).to_numpy() if groupby_column else np.ones(adata.n_obs, dtype=bool)
        adata_g = adata[group_mask].copy()
        coords_g = coords[group_mask]
        labels = adata_g.obs[cell_label_column].astype(str)
        counts = labels.value_counts()
        keep_labels = counts[counts >= min_cells_per_type].index.tolist()
        if len(keep_labels) < 2:
            warnings.append(f"{g}: skipped due to insufficient cell types after min_cells_per_type={min_cells_per_type}")
            continue

        keep_mask = labels.isin(keep_labels).to_numpy()
        adata_g = adata_g[keep_mask].copy()
        coords_g = coords_g[keep_mask]
        labels = adata_g.obs[cell_label_column].astype(str).tolist()

        radius_input = _coerce_positive_radius(request.radius)
        radius_used = radius_input if radius_input is not None else _estimate_radius(coords_g)
        estimated_radii[g] = radius_used
        modes = ["knn", "radius"] if neighbor_mode == "both" else [neighbor_mode]

        mode_rows_directed: List[Dict[str, Any]] = []
        mode_rows_undirected: List[Dict[str, Any]] = []
        matrices: Dict[str, Any] = {}
        n_edges_by_mode: Dict[str, int] = {}
        for mode in modes:
            if mode == "knn":
                edges = _build_edges_knn(coords_g, k=k)
            else:
                if radius_used is None:
                    warnings.append(f"{g}: radius mode skipped because radius could not be estimated")
                    continue
                edges = _build_edges_radius(coords_g, radius=radius_used)
            if len(edges) == 0:
                warnings.append(f"{g}: no edges generated for mode={mode}")
                continue
            computed = _compute_proximity_rows(
                labels=labels,
                edges=edges,
                mode=mode,
                metrics=metrics,
                include_directed=include_directed,
                include_undirected=include_undirected,
            )
            mode_rows_directed.extend(computed["rows_directed"])
            mode_rows_undirected.extend(computed["rows_undirected"])
            matrices[mode] = computed["matrices"]
            n_edges_by_mode[mode] = int(computed["n_edges"])

        if len(mode_rows_directed) == 0 and len(mode_rows_undirected) == 0:
            warnings.append(f"{g}: no valid proximity rows generated")
            continue

        scored_rows = mode_rows_undirected if len(mode_rows_undirected) > 0 else mode_rows_directed
        top_pairs = sorted(
            [r for r in scored_rows if r.get("value") is not None],
            key=lambda r: float(r.get("value") or -np.inf),
            reverse=True,
        )[:top_n_pairs]

        network = _build_network_payload(
            labels=labels,
            coords=coords_g,
            rows_undirected=mode_rows_undirected,
            rows_directed=mode_rows_directed,
            metric_priority=metrics,
        )
        groups_payload[g] = {
            "summary": {
                "group": g,
                "n_cells": int(adata_g.n_obs),
                "n_cell_types": int(len(set(labels))),
                "cell_type_counts": {str(k): int(v) for k, v in adata_g.obs[cell_label_column].astype(str).value_counts().to_dict().items()},
                "radius_used": radius_used,
                "n_edges_by_mode": n_edges_by_mode,
            },
            "matrices": matrices,
            "tables": {
                "directed": mode_rows_directed,
                "undirected": mode_rows_undirected,
            },
            "top_pairs": top_pairs,
            "network": network,
        }

    if len(groups_payload) == 0:
        raise HTTPException(status_code=400, detail="No groups could complete spatial proximity analysis")

    return {
        "mode": "grouped" if (groupby_column and len(groups_payload) > 1) else "global",
        "settings": {
            "cell_label_column": cell_label_column,
            "groupby_column": groupby_column or None,
            "neighbor_mode": neighbor_mode,
            "k": k,
            "radius": _coerce_positive_radius(request.radius),
            "estimated_radius_by_group": estimated_radii,
            "metrics": metrics,
            "include_directed": include_directed,
            "include_undirected": include_undirected,
            "min_cells_per_type": min_cells_per_type,
            "top_n_pairs": top_n_pairs,
            "filters_applied": bool(filters),
        },
        "groups": groups_payload,
        "warnings": warnings,
    }
