import anndata as ad
import plotly.graph_objects as go
from typing import Dict, Any
import numpy as np

PLOTLY_BASE_CATEGORICAL = [
    "#636EFA", "#EF553B", "#00CC96", "#AB63FA", "#FFA15A",
    "#19D3F3", "#FF6692", "#B6E880", "#FF97FF", "#FECB52",
]

def _categorical_color(index: int) -> str:
    if index < len(PLOTLY_BASE_CATEGORICAL):
        return PLOTLY_BASE_CATEGORICAL[index]
    k = index - len(PLOTLY_BASE_CATEGORICAL)
    hue = (k * 137.508 + 18) % 360
    sat = 64 + (k % 2) * 8
    light = 50 + (k % 3) * 6
    return f"hsl({hue:.1f}, {sat}%, {light}%)"

def create_embedding_plot(adata: ad.AnnData, embedding_type: str, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create interactive embedding plot (UMAP, t-SNE, PCA, etc.)"""
    color_by = params.get("color_by", None)
    embedding_key = "spatial" if embedding_type.lower() == "spatial" else f"X_{embedding_type}"
    
    if embedding_key not in adata.obsm:
        raise ValueError(f"{embedding_type.upper()} not computed yet")
    
    # Get coordinates
    embedding = adata.obsm[embedding_key]
    x_coords = embedding[:, 0]
    y_coords = embedding[:, 1]
    
    # Filters mask (if provided via params)
    # Passed from api/plots.py which calls get_subset_mask
    mask = params.get("mask", None)
    
    trace_data_list = []
    
    # If mask is present, we need to split data
    if mask is not None:
        mask = np.array(mask)
        # Background (False in mask)
        bg_indices = np.where(~mask)[0]
        # Foreground (True in mask)
        fg_indices = np.where(mask)[0]
    else:
        bg_indices = np.array([])
        fg_indices = np.arange(len(x_coords))


    # 1. Create Background Trace (Gray)
    if len(bg_indices) > 0:
        bg_trace = {
            "type": "scattergl",
            "x": x_coords[bg_indices].tolist(),
            "y": y_coords[bg_indices].tolist(),
            "mode": "markers",
            "marker": {
                "size": 3,
                "opacity": 0.3,
                "color": "#e2e8f0" # Light gray
            },
            "hoverinfo": "none", # No hover for background
            "name": "Filtered out"
        }
        trace_data_list.append(bg_trace)
        
    # 2. Create Foreground Trace (Colored)
    if len(fg_indices) > 0:
        fg_x = x_coords[fg_indices]
        fg_y = y_coords[fg_indices]
        
        # Color logic for foreground
        if color_by:
            fg_colors = []
            is_continuous = False
            
            if color_by in adata.obs.columns:
                all_colors = adata.obs[color_by].values
                fg_colors = all_colors[fg_indices]
                is_continuous = adata.obs[color_by].dtype.kind in 'iuf'
            elif color_by in adata.var_names:
                all_expr = adata[:, color_by].X
                if hasattr(all_expr, 'toarray'):
                    all_expr = all_expr.toarray().flatten()
                else:
                    all_expr = all_expr.flatten()
                fg_colors = all_expr[fg_indices]
                is_continuous = True # Gene expression is continuous
            else:
                 # Fallback
                 fg_colors = None

            if fg_colors is not None:
                if is_continuous:
                     # Check if fg_colors is numeric, if passed as object but contains numbers
                     # Scanpy/Pandas sometimes have object dtype for nullable ints
                     try:
                        fg_colors = fg_colors.astype(float)
                     except:
                        pass
                        
                     fg_trace = {
                        "type": "scattergl",
                        "x": fg_x,
                        "y": fg_y,
                        "mode": "markers",
                        "marker": {
                            "size": 3,
                            "opacity": 0.7,
                            "color": list(fg_colors),
                            "colorscale": "Viridis",
                            "showscale": True
                        },
                        "text": [f"{color_by}: {v:.2f}" for v in fg_colors],
                        "hoverinfo": "text",
                        "name": "Selected"
                     }
                     trace_data_list.append(fg_trace)
                else:
                    # Categorical: Split into multiple traces for legend
                    unique_vals = np.unique(fg_colors)
                    for idx, val in enumerate(unique_vals):
                        # Find indices in fg_colors where value matches
                        val_mask = fg_colors == val
                        
                        t = {
                           "type": "scattergl",
                           "x": fg_x[val_mask].tolist(),
                           "y": fg_y[val_mask].tolist(),
                           "mode": "markers",
                           "marker": {
                               "size": 3,
                               "opacity": 0.7,
                               "color": _categorical_color(idx),
                           },
                           "name": str(val),
                           "text": f"{color_by}: {val}",
                           "hoverinfo": "text"
                        }
                        trace_data_list.append(t)
        else:
            # No color selected, single trace
            fg_trace = {
                "type": "scattergl",
                "x": fg_x.tolist(),
                "y": fg_y.tolist(),
                "mode": "markers",
                "marker": {
                    "size": 3,
                    "opacity": 0.7,
                    "color": "steelblue"
                },
                "name": "Selected",
                "text": "Selected",
                "hoverinfo": "text"
            }
            trace_data_list.append(fg_trace)
    
    # Layout
    title = "SPATIAL" if embedding_type.lower() == "spatial" else f"{embedding_type.upper()}"
    if color_by:
        title += f" colored by {color_by}"
    is_umap = embedding_type.lower() == "umap"
    is_spatial = embedding_type.lower() == "spatial"

    yaxis = {
        "title": "Y" if is_spatial else f"{embedding_type.upper()}2",
        "showgrid": False,
        "zeroline": False,
        "showticklabels": not is_umap,
        "ticks": "" if is_umap else "outside",
    }
    if is_spatial:
        yaxis["scaleanchor"] = "x"

    layout = {
        "title": title,
        "xaxis": {
            "title": "X" if is_spatial else f"{embedding_type.upper()}1",
            "showgrid": False,
            "zeroline": False,
            "showticklabels": not is_umap,
            "ticks": "" if is_umap else "outside",
        },
        "yaxis": yaxis,
        "hovermode": "closest",
        "plot_bgcolor": "white",
        "legend": {"itemsizing": "constant"},
        "showlegend": False,
        "autosize": True,
        "margin": {"l": 50, "r": 50, "t": 50, "b": 50}
    }
    
    return {
        "data": trace_data_list,
        "layout": layout
    }

# Keep backward compatibility
def create_umap_plot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create UMAP plot (deprecated, use create_embedding_plot)"""
    return create_embedding_plot(adata, "umap", params)
