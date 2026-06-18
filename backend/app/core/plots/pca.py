import anndata as ad
import plotly.graph_objects as go
from typing import Dict, Any

def create_pca_variance_plot(adata: ad.AnnData) -> Dict[str, Any]:
    """Create PCA variance ratio plot"""
    if "pca" not in adata.uns:
        raise ValueError("PCA not computed yet")
    
    var_ratio = adata.uns["pca"]["variance_ratio"]
    
    trace = go.Scatter(
        x=list(range(1, len(var_ratio) + 1)),
        y=var_ratio.tolist() if hasattr(var_ratio, 'tolist') else list(var_ratio),
        mode='lines+markers',
        marker=dict(size=6),
        name='Variance Ratio'
    )
    
    layout = {
        "title": "PCA Variance Ratio",
        "xaxis": {"title": "Principal Component"},
        "yaxis": {"title": "Variance Ratio"},
        # "height": 400,
        "autosize": True,
        "margin": {"l": 50, "r": 50, "t": 50, "b": 50}
    }
    
    return {
        "data": [trace.to_plotly_json()],
        "layout": layout
    }

def create_pca_scatter_plot(adata: ad.AnnData, params: Dict[str, Any]) -> Dict[str, Any]:
    """Create PCA scatter plot (PC1 vs PC2)"""
    if "X_pca" not in adata.obsm:
        raise ValueError("PCA not computed yet")
    
    coords = adata.obsm["X_pca"][:, :2]
    color_by = params.get("color_by")
    
    # Handle colors
    marker_dict = dict(size=3)
    hover_text = None
    
    if color_by and color_by in adata.obs.columns:
        colors = adata.obs[color_by].values
        
        # Check if continuous
        dtype = adata.obs[color_by].dtype
        is_continuous = dtype.kind in 'iuf'  # integer, unsigned int, float
        
        # Convert to list
        if hasattr(colors, 'tolist'):
            colors_list = colors.tolist()
        else:
            colors_list = list(colors)
            
        if is_continuous:
            marker_dict["color"] = colors_list
            marker_dict["colorscale"] = "Viridis"
            marker_dict["showscale"] = True
            marker_dict["colorbar"] = dict(title=color_by)
            # Add text for hover
            hover_text = [f"{color_by}: {v:.2f}" for v in colors_list]
        else:
            # Categorical - map to indices
            unique_vals = sorted(list(set(colors_list)))
            color_indices = [unique_vals.index(v) for v in colors_list]
            marker_dict["color"] = color_indices
            marker_dict["colorscale"] = "Viridis" # Use categorical scale if possible or map
            marker_dict["showscale"] = False
            # Add text for hover
            hover_text = [f"{color_by}: {v}" for v in colors_list]
            
    else:
        marker_dict["color"] = 'blue'

    trace = go.Scattergl(
        x=coords[:, 0].tolist(),
        y=coords[:, 1].tolist(),
        mode='markers',
        marker=marker_dict,
        text=hover_text,
        hoverinfo="text" if hover_text else None,
        name='cells'
    )
    
    layout = {
        "title": "PCA: PC1 vs PC2",
        "xaxis": {"title": "PC1"},
        "yaxis": {"title": "PC2"},
        # "height": 400,
        "autosize": True,
        "margin": {"l": 50, "r": 50, "t": 50, "b": 50}
    }
    
    return {
        "data": [trace.to_plotly_json()],
        "layout": layout
    }
