import anndata as ad
import plotly.graph_objects as go
from typing import Dict, Any, List
import pandas as pd
import numpy as np
import math

PLOTLY_BASE_CATEGORICAL = [
    "#636EFA", "#EF553B", "#00CC96", "#AB63FA", "#FFA15A",
    "#19D3F3", "#FF6692", "#B6E880", "#FF97FF", "#FECB52",
]
BAR_BORDER_COLOR = "rgba(15, 23, 42, 0.45)"
DOT_BORDER_COLOR = "rgba(15, 23, 42, 0.55)"

def _categorical_color(index: int) -> str:
    if index < len(PLOTLY_BASE_CATEGORICAL):
        return PLOTLY_BASE_CATEGORICAL[index]
    k = index - len(PLOTLY_BASE_CATEGORICAL)
    hue = (k * 137.508 + 18) % 360
    sat = 64 + (k % 2) * 8
    light = 50 + (k % 3) * 6
    return f"hsl({hue:.1f}, {sat}%, {light}%)"


def _normalize_groupby(value: Any, default: str = "leiden") -> str:
    """Accept legacy/list input and normalize to a single obs column name."""
    if isinstance(value, list):
        cleaned = [str(v).strip() for v in value if str(v).strip()]
        if cleaned:
            return cleaned[0]
        return default
    text = str(value).strip() if value is not None else ""
    return text or default


def _dot_size_from_pct(pct: float, min_size: float = 4.0, scale: float = 0.22) -> float:
    """Map percent-expressing to visible marker size with a non-zero floor."""
    p = float(np.clip(pct, 0.0, 100.0))
    return min_size + p * scale


def _dot_legend_breaks(max_pct: float) -> List[int]:
    """Build 4 legend ticks with dynamic max rounded to nearest 10."""
    safe_max = max(10.0, float(max_pct))
    legend_max = int(math.ceil(safe_max / 10.0) * 10)
    return [max(1, int(round(legend_max * f))) for f in (0.25, 0.5, 0.75, 1.0)]

def create_barplot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create cell proportion bar plot"""
    groupby = params.get("groupby", "leiden")
    hue = params.get("hue", None)
    
    # Validation
    if isinstance(groupby, str):
        if groupby not in adata.obs.columns:
            raise ValueError(f"{groupby} not found in obs")
        group_vars = [groupby]
    elif isinstance(groupby, list):
        for g in groupby:
            if g not in adata.obs.columns:
                raise ValueError(f"{g} not found in obs")
        group_vars = groupby
    else:
        raise ValueError("groupby must be string or list of strings")

    if hue:
        if hue not in adata.obs.columns:
             raise ValueError(f"{hue} not found in obs")
        group_vars = group_vars + [hue]

    # Calculate counts
    # We use groupby on adata.obs directly
    counts = adata.obs.groupby(group_vars).size()
    
    # Create traces
    plot_data = []
    table_rows_all: List[Dict[str, Any]] = []
    
    if hue:
        # Stacked bar plot
        # Normalize within each X-axis group
        # If groupby is singleton list, unstack might result in different shape than if multi-index
        
        # Calculate percentages:
        # 1. Group by X-axis variables (all except hue)
        # 2. Divide count by sum of counts in that group
        
        x_vars = group_vars[:-1] # All except hue (last one)
        
        # Work with pandas DataFrame for easier manipulation
        df = counts.reset_index(name='count')
        
        # Calculate totals per x-group
        totals = df.groupby(x_vars)['count'].transform('sum')
        df['percent'] = (df['count'] / totals) * 100
        def make_group_label(row):
            if len(x_vars) == 1:
                return str(row[x_vars[0]])
            return " | ".join([str(row[v]) for v in x_vars])
        table_rows_all = [
            {
                "group": make_group_label(row),
                "hue": str(row[hue]),
                "count": int(row["count"]),
                "percent": float(row["percent"]),
            }
            for _, row in df.iterrows()
        ]
        
        # Get unique hue values for traces
        hue_values = sorted(df[hue].unique())
        
        for idx, hue_val in enumerate(hue_values):
            subset = df[df[hue] == hue_val]
            
            # Prepare X and Y
            if len(x_vars) == 1:
                x_val = subset[x_vars[0]].astype(str).tolist()
            else:
                 # Multicategory x-axis
                 # Plotly expects list of lists [[cat1_val1, cat1_val2], [cat2_val1, cat2_val2]] or combined string?
                 # Actually, mostly simpler to just convert to tuple string or use multicategory array
                 # Let's use tuple string for simplicity and robustness first, or proper multicategory if possible.
                 # Actually, Plotly handles MultiIndex if we pass it correctly.
                 # But sticking to simple lists is safest for json serialization.
                 # Let's create a combined string for X if multiple vars, or use Arrays.
                 # Let's try to just pass the values as arrays.
                 x_val = [subset[v].astype(str).tolist() for v in x_vars]
                 # Flatten if it's just meant to be a single array of strings? No, Multicategory needs array of arrays.
                 # Wait, for a bar plot in plotly.js, multicategory x is supported.
                 
            # If we want simple serialization:
            if len(x_vars) == 1:
                x_final = subset[x_vars[0]].astype(str).tolist()
            else:
                 # Multicategory
                 # Construct valid x as list of values for each level
                 x_final = [subset[col].astype(str).tolist() for col in x_vars]

            trace = go.Bar(
                x=x_final,
                y=subset['percent'].tolist(),
                name=str(hue_val),
                marker_color=_categorical_color(idx),
                marker_line_color=BAR_BORDER_COLOR,
                marker_line_width=1,
            )
            plot_data.append(trace.to_plotly_json())
            
        barmode = 'stack'
        
    else:
        # No hue, simple bar plot (or multi-groupby simple bar)
        # Group by all vars, count, calculate total sum? 
        # Usually "proportion" implies proportion of Total.
        
        df = counts.reset_index(name='count')
        df['percent'] = (df['count'] / df['count'].sum()) * 100
        def make_group_label(row):
            if len(group_vars) == 1:
                return str(row[group_vars[0]])
            return " | ".join([str(row[v]) for v in group_vars])
        table_rows_all = [
            {
                "group": make_group_label(row),
                "hue": "",
                "count": int(row["count"]),
                "percent": float(row["percent"]),
            }
            for _, row in df.iterrows()
        ]
        
        if len(group_vars) == 1:
             x_final = df[group_vars[0]].astype(str).tolist()
        else:
             x_final = [df[col].astype(str).tolist() for col in group_vars]

        trace = go.Bar(
            x=x_final,
            y=df['percent'].tolist(),
            marker_color='steelblue',
            marker_line_color=BAR_BORDER_COLOR,
            marker_line_width=1,
            name="Percentage" # Single trace
        )
        plot_data.append(trace.to_plotly_json())
        barmode = 'group'

    x_title = " / ".join(groupby) if isinstance(groupby, list) else groupby
    
    layout = {
        "title": f"Cell Proportions by {x_title}" + (f" colored by {hue}" if hue else ""),
        "xaxis": {"title": x_title, "automargin": True, "showgrid": False},
        "yaxis": {"title": "Percentage (%)", "range": [0, 100], "automargin": True, "showgrid": False},
        "barmode": barmode,
        "autosize": True,
        "margin": {"l": 60, "r": 20, "t": 40, "b": 100}
    }
    
    return {
        "data": plot_data,
        "layout": layout,
        "table_columns": [
            {"key": "group", "label": "group"},
            {"key": "hue", "label": "hue"},
            {"key": "count", "label": "count"},
            {"key": "percent", "label": "percent"},
        ],
        "table_rows_all": table_rows_all,
    }

def create_dotplot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create gene expression dot plot with single trace and optional groupings"""
    genes_str = params.get("genes", "")
    groupby = _normalize_groupby(params.get("groupby", "leiden"), default="leiden")
    gene_groups_str = params.get("gene_groups", "") # Optional grouping for X-axis
    
    genes = [g.strip() for g in genes_str.split(",") if g.strip()]
    if not genes:
        genes = adata.var_names[:5].tolist()
    
    # Ensure unique variable names for safe indexing
    adata.var_names_make_unique()
    
    # Filter valid genes and their corresponding groups
    valid_genes = []
    valid_groups = []
    
    if gene_groups_str:
        gene_groups = [g.strip() for g in gene_groups_str.split(",") if g.strip()]
        # Ensure parity
        for i, g in enumerate(genes):
            if g in adata.var_names:
                valid_genes.append(g)
                if i < len(gene_groups):
                    valid_groups.append(gene_groups[i])
                else:
                    valid_groups.append("")
    else:
        valid_genes = [g for g in genes if g in adata.var_names]

    if not valid_genes:
        raise ValueError("No valid genes found")
    
    if groupby not in adata.obs.columns:
        raise ValueError(f"{groupby} not found in obs")
    
    groups = sorted(adata.obs[groupby].unique())
    
    # Load only necessary data into memory to avoid nested views and improve performance
    adata_sub = adata[:, valid_genes].to_memory()
    
    # Flatten data for a single trace
    all_x = []
    all_y = []
    all_mean = []
    all_pct = []
    table_rows_all: List[Dict[str, Any]] = []
    
    # Construction of X for multi-category
    if valid_groups:
        x_final = [[], []]
        for group in groups:
            group_adata = adata_sub[adata_sub.obs[groupby] == group]
            for i, gene in enumerate(valid_genes):
                expr = group_adata[:, gene].X
                if hasattr(expr, 'toarray'):
                    expr = expr.toarray().flatten()
                else:
                    expr = expr.flatten()
                
                expr = np.nan_to_num(expr, nan=0.0, posinf=0.0, neginf=0.0)
                
                x_final[0].append(valid_groups[i] if valid_groups[i] else "General")
                x_final[1].append(gene)
                all_y.append(str(group))
                all_mean.append(float(expr.mean()) if len(expr) > 0 else 0.0)
                all_pct.append(float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0)
                table_rows_all.append({
                    "group": str(group),
                    "gene": str(gene),
                    "mean_expr": float(expr.mean()) if len(expr) > 0 else 0.0,
                    "pct_expr": float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0,
                })
        all_x = x_final
    else:
        for group in groups:
            group_adata = adata_sub[adata_sub.obs[groupby] == group]
            for gene in valid_genes:
                expr = group_adata[:, gene].X
                if hasattr(expr, 'toarray'):
                    expr = expr.toarray().flatten()
                else:
                    expr = expr.flatten()
                
                expr = np.nan_to_num(expr, nan=0.0, posinf=0.0, neginf=0.0)
                
                all_x.append(gene)
                all_y.append(str(group))
                all_mean.append(float(expr.mean()) if len(expr) > 0 else 0.0)
                all_pct.append(float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0)
                table_rows_all.append({
                    "group": str(group),
                    "gene": str(gene),
                    "mean_expr": float(expr.mean()) if len(expr) > 0 else 0.0,
                    "pct_expr": float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0,
                })
    
    # Create single trace
    max_pct = max(all_pct) if all_pct else 100.0
    legend_pcts = _dot_legend_breaks(max_pct)

    trace = go.Scatter(
        x=all_x,
        y=all_y,
        mode='markers',
        marker=dict(
            size=[_dot_size_from_pct(p) for p in all_pct],
            color=all_mean,
            colorscale='Reds',
            line=dict(color=DOT_BORDER_COLOR, width=0.9),
            showscale=True,
            colorbar=dict(
                title="Mean<br>Expression",
                x=1.1,
                len=0.4,
                y=0.75,
                yanchor="middle"
            )
        ),
        text=[f"Pct: {p:.1f}%<br>Mean: {m:.2f}" for p, m in zip(all_pct, all_mean)],
        hoverinfo='text+x+y',
        showlegend=False
    )

    # Add dummy traces for size legend
    size_legend_traces = []
    for pct in legend_pcts:
        size_legend_traces.append(go.Scatter(
            x=[None], y=[None],
            mode='markers',
            marker=dict(size=_dot_size_from_pct(pct), color='gray'),
            legendgroup='size',
            showlegend=True,
            name=f"{pct}%"
        ))
    
    xaxis: Dict[str, Any] = {
        "title": "Gene",
        "automargin": True,
        "showgrid": False,
    }
    # Force categorical gene axis to avoid Plotly auto-casting to numeric axis.
    if not valid_groups:
        gene_labels = [str(g) for g in valid_genes]
        xaxis.update({
            "type": "category",
            "categoryorder": "array",
            "categoryarray": gene_labels,
            "tickmode": "array",
            "tickvals": gene_labels,
            "ticktext": gene_labels,
        })

    layout = {
        "title": "Gene Expression Dot Plot",
        "legend": {
            "title": {"text": "Fraction of cells<br>expressing (%)"},
            "x": 1.1,
            "y": 0.25,
            "yanchor": "middle"
        },
        "height": max(500, len(groups) * 40 + 200),
        "xaxis": xaxis,
        "yaxis": {
            "type": "category", 
            "automargin": True,
            "showgrid": False,
            "zeroline": False,
            "categoryorder": "array",
            "categoryarray": [str(g) for g in groups]
        },
        # Backend controls the height; autosize: True ensures width fills container
        "autosize": True,
        "margin": {"l": 100, "r": 120, "t": 80, "b": 100}
    }

    return {
        "data": [trace.to_plotly_json()] + [t.to_plotly_json() for t in size_legend_traces],
        "layout": layout,
        "table_columns": [
            {"key": "group", "label": "group"},
            {"key": "gene", "label": "gene"},
            {"key": "mean_expr", "label": "mean_expr"},
            {"key": "pct_expr", "label": "pct_expr"},
        ],
        "table_rows_all": table_rows_all,
    }


def create_gene_barplot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create grouped barplot for selected genes mean expression across groups."""
    genes_str = params.get("genes", "")
    groupby = _normalize_groupby(params.get("groupby", "leiden"), default="leiden")
    hue = _normalize_groupby(params.get("hue", ""), default="")
    hue = hue if hue else None

    genes = [g.strip() for g in str(genes_str).split(",") if g.strip()]
    if not genes:
        genes = adata.var_names[:3].tolist()

    adata.var_names_make_unique()
    valid_genes = [g for g in genes if g in adata.var_names]
    if not valid_genes:
        raise ValueError("No valid genes found")

    if groupby not in adata.obs.columns:
        raise ValueError(f"{groupby} not found in obs")
    if hue and hue not in adata.obs.columns:
        raise ValueError(f"{hue} not found in obs")

    groups = sorted(adata.obs[groupby].astype(str).unique().tolist())
    hue_values = sorted(adata.obs[hue].astype(str).unique().tolist()) if hue else [""]
    adata_sub = adata[:, valid_genes].to_memory()

    table_rows_all: List[Dict[str, Any]] = []
    traces = []
    color_idx = 0
    for group in groups:
        for hue_val in hue_values:
            y_vals: List[float] = []
            for gene in valid_genes:
                mask = adata_sub.obs[groupby].astype(str) == group
                if hue:
                    mask = mask & (adata_sub.obs[hue].astype(str) == hue_val)
                group_adata = adata_sub[mask]
                expr = group_adata[:, gene].X
                if hasattr(expr, 'toarray'):
                    expr = expr.toarray().flatten()
                else:
                    expr = expr.flatten()
                expr = np.nan_to_num(expr, nan=0.0, posinf=0.0, neginf=0.0)
                mean_expr = float(expr.mean()) if len(expr) > 0 else 0.0
                pct_expr = float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0
                y_vals.append(mean_expr)
                table_rows_all.append({
                    "group": str(group),
                    "hue": str(hue_val) if hue else "",
                    "gene": str(gene),
                    "mean_expr": mean_expr,
                    "pct_expr": pct_expr,
                    "n_cells": int(len(expr)),
                })

            trace_name = f"{group} | {hue_val}" if hue else str(group)
            traces.append(go.Bar(
                x=valid_genes,
                y=y_vals,
                name=trace_name,
                marker_color=_categorical_color(color_idx),
                marker_line_color=BAR_BORDER_COLOR,
                marker_line_width=1,
            ))
            color_idx += 1

    layout = {
        "title": f"Gene Expression Bar Plot by {groupby}" + (f" (hue: {hue})" if hue else ""),
        "xaxis": {"title": "Gene", "automargin": True, "showgrid": False},
        "yaxis": {"title": "Mean Expression", "automargin": True, "showgrid": False},
        "barmode": "group",
        "autosize": True,
        "margin": {"l": 80, "r": 20, "t": 90, "b": 140},
        "legend": {
            "orientation": "h",
            "y": -0.22,
            "x": 0,
            "yanchor": "top",
            "xanchor": "left",
        },
    }

    return {
        "data": [t.to_plotly_json() for t in traces],
        "layout": layout,
        "table_columns": [
            {"key": "group", "label": "group"},
            {"key": "hue", "label": "hue"},
            {"key": "gene", "label": "gene"},
            {"key": "mean_expr", "label": "mean_expr"},
            {"key": "pct_expr", "label": "pct_expr"},
            {"key": "n_cells", "label": "n_cells"},
        ],
        "table_rows_all": table_rows_all,
    }

def create_comparison_dotplot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create gene expression dot plot with two categories as X and Y axes"""
    genes_str = params.get("genes", "")
    groupby1 = _normalize_groupby(params.get("groupby", "leiden"), default="leiden")  # X-axis
    groupby2 = _normalize_groupby(params.get("groupby2", ""), default="")       # Y-axis
    
    if not groupby2:
        return create_dotplot(adata, params)
        
    # Only take the first gene for this type of plot
    genes = [g.strip() for g in genes_str.split(",") if g.strip()]
    if not genes:
        genes = adata.var_names[:1].tolist()
    
    gene = genes[0]
    adata.var_names_make_unique()
    if gene not in adata.var_names:
        raise ValueError(f"Gene {gene} not found")
    
    if groupby1 not in adata.obs.columns or groupby2 not in adata.obs.columns:
        raise ValueError(f"One or both categories not found: {groupby1}, {groupby2}")
    
    # Get unique categories for axes
    cats_x = sorted(adata.obs[groupby1].astype(str).unique())
    cats_y = sorted(adata.obs[groupby2].astype(str).unique())
    
    # Load just this gene into memory
    adata_gene = adata[:, [gene]].to_memory()
    
    all_x = []
    all_y = []
    all_mean = []
    all_pct = []
    table_rows_all: List[Dict[str, Any]] = []
    
    for y_cat in cats_y:
        for x_cat in cats_x:
            subset = adata_gene[(adata_gene.obs[groupby1].astype(str) == x_cat) & 
                                (adata_gene.obs[groupby2].astype(str) == y_cat)]
            
            if subset.n_obs > 0:
                expr = subset.X
                if hasattr(expr, 'toarray'):
                    expr = expr.toarray().flatten()
                else:
                    expr = expr.flatten()
                
                expr = np.nan_to_num(expr, nan=0.0, posinf=0.0, neginf=0.0)
                
                all_x.append(x_cat)
                all_y.append(y_cat)
                all_mean.append(float(expr.mean()) if len(expr) > 0 else 0.0)
                all_pct.append(float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0)
                table_rows_all.append({
                    "group_x": str(x_cat),
                    "group_y": str(y_cat),
                    "gene": str(gene),
                    "mean_expr": float(expr.mean()) if len(expr) > 0 else 0.0,
                    "pct_expr": float((expr > 0).mean() * 100) if len(expr) > 0 else 0.0,
                })
            else:
                all_x.append(x_cat)
                all_y.append(y_cat)
                all_mean.append(0.0)
                all_pct.append(0.0)
                table_rows_all.append({
                    "group_x": str(x_cat),
                    "group_y": str(y_cat),
                    "gene": str(gene),
                    "mean_expr": 0.0,
                    "pct_expr": 0.0,
                })
    
    # Create single trace
    max_pct = max(all_pct) if all_pct else 100.0
    legend_pcts = _dot_legend_breaks(max_pct)

    trace = go.Scatter(
        x=all_x,
        y=all_y,
        mode='markers',
        marker=dict(
            size=[_dot_size_from_pct(p) for p in all_pct],
            color=all_mean,
            colorscale='Reds',
            line=dict(color=DOT_BORDER_COLOR, width=0.9),
            showscale=True,
            colorbar=dict(
                title="Mean<br>Expression",
                x=1.1,
                len=0.4,
                y=0.75,
                yanchor="middle"
            )
        ),
        text=[f"Pct: {p:.1f}%<br>Mean: {m:.2f}" for p, m in zip(all_pct, all_mean)],
        hoverinfo='text+x+y',
        showlegend=False
    )

    # Add dummy traces for size legend
    size_legend_traces = []
    for pct in legend_pcts:
        size_legend_traces.append(go.Scatter(
            x=[None], y=[None],
            mode='markers',
            marker=dict(size=_dot_size_from_pct(pct), color='gray'),
            legendgroup='size',
            showlegend=True,
            name=f"{pct}%"
        ))
    
    layout = {
        "title": f"{gene} Expression: {groupby2} vs {groupby1}",
        "legend": {
            "title": {"text": "Fraction of cells<br>expressing (%)"},
            "x": 1.1,
            "y": 0.25,
            "yanchor": "middle"
        },
        "height": max(500, len(cats_y) * 40 + 160),
        "xaxis": {"automargin": True},
        "yaxis": {
            "type": "category", 
            "automargin": True,
            "categoryorder": "array",
            "categoryarray": cats_y
        },
        "margin": {"l": 100, "r": 120, "t": 80, "b": 100}
    }
    
    return {
        "data": [trace.to_plotly_json()] + [t.to_plotly_json() for t in size_legend_traces],
        "layout": layout,
        "table_columns": [
            {"key": "group_x", "label": "group_x"},
            {"key": "group_y", "label": "group_y"},
            {"key": "gene", "label": "gene"},
            {"key": "mean_expr", "label": "mean_expr"},
            {"key": "pct_expr", "label": "pct_expr"},
        ],
        "table_rows_all": table_rows_all,
    }

def create_violin_plot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create violin plot for gene expression"""
    gene = params.get("gene", params.get("genes", adata.var_names[0]))
    groupby = _normalize_groupby(params.get("groupby", "leiden"), default="leiden")
    
    if gene not in adata.var_names:
        raise ValueError(f"Gene {gene} not found")
    
    if groupby not in adata.obs.columns:
        raise ValueError(f"{groupby} not found in obs")
    
    # Get expression data
    adata.var_names_make_unique()
    groups = sorted(adata.obs[groupby].unique())
    
    # Load just this gene into memory to avoid view-of-view and improve speed
    adata_gene = adata[:, [gene]].to_memory()
    
    traces = []
    table_rows_all: List[Dict[str, Any]] = []
    for group in groups:
        group_adata = adata_gene[adata_gene.obs[groupby] == group]
        expr = group_adata.X
        if hasattr(expr, 'toarray'):
            expr = expr.toarray().flatten()
        expr = np.nan_to_num(expr, nan=0.0, posinf=0.0, neginf=0.0)
        expr_list = expr.tolist()
        if len(expr_list) > 0:
            q1, median, q3 = np.percentile(expr_list, [25, 50, 75]).tolist()
            min_v = float(np.min(expr_list))
            max_v = float(np.max(expr_list))
            mean_v = float(np.mean(expr_list))
        else:
            q1 = median = q3 = min_v = max_v = mean_v = 0.0
        table_rows_all.append({
            "group": str(group),
            "gene": str(gene),
            "n_cells": int(len(expr_list)),
            "mean": mean_v,
            "median": float(median),
            "q1": float(q1),
            "q3": float(q3),
            "min": min_v,
            "max": max_v,
        })
        
        traces.append(go.Violin(
            y=expr_list,
            name=str(group),
            box_visible=True,
            meanline_visible=True
        ))
    
    layout = {
        "title": f"{gene} Expression by {groupby}",
        "xaxis": {"automargin": True},
        "yaxis": {"type": "linear", "title": "Expression", "automargin": True},
        "autosize": True,
        "margin": {"l": 100, "r": 120, "t": 80, "b": 100}
    }
    
    return {
        "data": [t.to_plotly_json() for t in traces],
        "layout": layout,
        "table_columns": [
            {"key": "group", "label": "group"},
            {"key": "gene", "label": "gene"},
            {"key": "n_cells", "label": "n_cells"},
            {"key": "mean", "label": "mean"},
            {"key": "median", "label": "median"},
            {"key": "q1", "label": "q1"},
            {"key": "q3", "label": "q3"},
            {"key": "min", "label": "min"},
            {"key": "max", "label": "max"},
        ],
        "table_rows_all": table_rows_all,
    }
