import anndata as ad
import plotly.graph_objects as go
from plotly.subplots import make_subplots
from typing import Dict, Any

def create_qc_violin_plot(adata: ad.AnnData) -> Dict[str, Any]:
    """Create QC violin plots"""
    fig = make_subplots(rows=1, cols=3, subplot_titles=(
        "n_genes_by_counts", "total_counts", "pct_counts_mt"
    ))
    
    fig.add_trace(go.Violin(
        y=adata.obs["n_genes_by_counts"].tolist(),
        box_visible=True,
        line_color='blue',
        name='n_genes'
    ), row=1, col=1)
    
    fig.add_trace(go.Violin(
        y=adata.obs["total_counts"].tolist(),
        box_visible=True,
        line_color='green',
        name='total_counts'
    ), row=1, col=2)
    
    fig.add_trace(go.Violin(
        y=adata.obs["pct_counts_mt"].tolist(),
        box_visible=True,
        line_color='orange',
        name='pct_mt'
    ), row=1, col=3)
    
    fig.update_layout(
        title="Quality Control Metrics",
        showlegend=False,
        # height=400, # Remove fixed height to allow generic resizing or handle consistently
        autosize=True,
        margin={"l": 50, "r": 50, "t": 50, "b": 50}
    )
    
    return {
        "data": [t.to_plotly_json() for t in fig.data],
        "layout": fig.layout.to_plotly_json()
    }

def create_qc_scatter_plot(adata: ad.AnnData) -> Dict[str, Any]:
    """Create QC scatter plots"""
    fig = make_subplots(rows=1, cols=2, subplot_titles=(
        "Total counts vs n_genes", "Total counts vs % MT"
    ))
    
    # Scatter 1
    fig.add_trace(go.Scattergl(
        x=adata.obs["total_counts"].tolist(),
        y=adata.obs["n_genes_by_counts"].tolist(),
        mode='markers',
        marker=dict(size=3, color='blue'),
        name='cells'
    ), row=1, col=1)
    
    # Scatter 2
    fig.add_trace(go.Scattergl(
        x=adata.obs["total_counts"].tolist(),
        y=adata.obs["pct_counts_mt"].tolist(),
        mode='markers',
        marker=dict(size=3, color='red'),
        name='cells'
    ), row=1, col=2)
    
    fig.update_xaxes(title_text="Total counts", row=1, col=1)
    fig.update_yaxes(title_text="n_genes_by_counts", row=1, col=1)
    fig.update_xaxes(title_text="Total counts", row=1, col=2)
    fig.update_yaxes(title_text="% Mitochondrial", row=1, col=2)
    
    fig.update_layout(
        title="QC Scatter Plots",
        showlegend=False,
        # height=400,
        autosize=True,
        margin={"l": 50, "r": 50, "t": 50, "b": 50}
    )
    
    return {
        "data": [t.to_plotly_json() for t in fig.data],
        "layout": fig.layout.to_plotly_json()
    }
