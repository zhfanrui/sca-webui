from datetime import datetime
from types import SimpleNamespace

import numpy as np
import pandas as pd
from anndata import AnnData
from fastapi.testclient import TestClient

from main import app
from app.api import markers


def _mk_spatial_adata() -> AnnData:
    x = np.random.rand(8, 4)
    obs = pd.DataFrame(
        {
            "cell_type": ["A", "A", "A", "A", "B", "B", "B", "B"],
            "sample": ["s1", "s1", "s1", "s1", "s2", "s2", "s2", "s2"],
        },
        index=[f"cell_{i}" for i in range(8)],
    )
    var = pd.DataFrame(index=[f"g{i}" for i in range(4)])
    adata = AnnData(X=x, obs=obs, var=var)
    adata.obsm["spatial"] = np.array(
        [
            [0.0, 0.0],
            [0.5, 0.0],
            [1.0, 0.0],
            [1.5, 0.0],
            [5.0, 0.0],
            [5.5, 0.0],
            [6.0, 0.0],
            [6.5, 0.0],
        ],
        dtype=float,
    )
    return adata


def _mock_project():
    return SimpleNamespace(
        id="p1",
        name="spatial",
        created_at=datetime.now(),
        updated_at=datetime.now(),
        data_path=None,
    )


def test_compute_proximity_rows_basic():
    labels = ["A", "A", "B", "B"]
    edges = [
        (0, 1, 1.0),
        (1, 0, 1.0),
        (2, 3, 1.0),
        (3, 2, 1.0),
    ]
    out = markers._compute_proximity_rows(
        labels=labels,
        edges=edges,
        mode="knn",
        metrics=["nn_freq", "mean_nn_dist", "enrichment"],
        include_directed=True,
        include_undirected=True,
    )
    assert out["n_edges"] == 4
    assert len(out["rows_directed"]) > 0
    assert len(out["rows_undirected"]) > 0
    directed_nn = [r for r in out["rows_directed"] if r["metric"] == "nn_freq" and r["source"] == "A" and r["target"] == "A"]
    assert directed_nn
    assert float(directed_nn[0]["value"]) == 1.0


def test_spatial_proximity_api_grouped(monkeypatch):
    adata = _mk_spatial_adata()
    monkeypatch.setattr(markers.project_service, "get_project", lambda _pid: _mock_project())
    monkeypatch.setattr(markers, "get_adata_path", lambda _pid, _project: SimpleNamespace(exists=lambda: True, __str__=lambda self: "/tmp/mock.h5ad"))
    monkeypatch.setattr(markers, "read_adata", lambda *_args, **_kwargs: adata)

    client = TestClient(app)
    payload = {
        "cell_label_column": "cell_type",
        "groupby_column": "sample",
        "neighbor_mode": "both",
        "k": 2,
        "metrics": ["nn_freq", "mean_nn_dist", "enrichment"],
        "include_directed": True,
        "include_undirected": True,
        "min_cells_per_type": 1,
        "top_n_pairs": 10,
    }
    res = client.post("/api/projects/p1/markers/spatial-proximity", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["mode"] in {"grouped", "global"}
    assert "groups" in body and isinstance(body["groups"], dict)
    assert len(body["groups"]) >= 1
    one_group = next(iter(body["groups"].values()))
    assert "network" in one_group
    assert "top_pairs" in one_group


def test_spatial_proximity_api_filters_and_missing_spatial(monkeypatch):
    adata = _mk_spatial_adata()
    monkeypatch.setattr(markers.project_service, "get_project", lambda _pid: _mock_project())
    monkeypatch.setattr(markers, "get_adata_path", lambda _pid, _project: SimpleNamespace(exists=lambda: True, __str__=lambda self: "/tmp/mock.h5ad"))
    monkeypatch.setattr(markers, "read_adata", lambda *_args, **_kwargs: adata)

    client = TestClient(app)
    res_ok = client.post(
        "/api/projects/p1/markers/spatial-proximity",
        json={
            "cell_label_column": "cell_type",
            "neighbor_mode": "knn",
            "k": 1,
            "min_cells_per_type": 1,
            "filters": {"categorical": {"sample": ["s1"]}, "numerical": {}},
        },
    )
    assert res_ok.status_code == 200
    body_ok = res_ok.json()
    group = next(iter(body_ok["groups"].values()))
    assert int(group["summary"]["n_cells"]) == 4

    adata_no_spatial = _mk_spatial_adata()
    del adata_no_spatial.obsm["spatial"]
    monkeypatch.setattr(markers, "read_adata", lambda *_args, **_kwargs: adata_no_spatial)
    res_bad = client.post("/api/projects/p1/markers/spatial-proximity", json={"cell_label_column": "cell_type"})
    assert res_bad.status_code == 400
    assert "Spatial coordinates not found" in res_bad.json()["detail"]
