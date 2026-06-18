import numpy as np
import pandas as pd
import pytest
from anndata import AnnData

from app.core.spatial.ingest import extract_and_register_spatial_coords
from app.core.spatial.ingest import extract_and_register_spatial_coords_from_file


def _mk_adata(n_obs: int = 4, n_vars: int = 3) -> AnnData:
    x = np.random.rand(n_obs, n_vars)
    obs = pd.DataFrame(index=[f"cell_{i}" for i in range(n_obs)])
    var = pd.DataFrame(index=[f"gene_{j}" for j in range(n_vars)])
    return AnnData(X=x, obs=obs, var=var)


def test_uses_existing_spatial_obsm():
    adata = _mk_adata()
    adata.obsm["spatial"] = np.array([[0.0, 1.0], [2.0, 3.0], [4.0, 5.0], [6.0, 7.0]])
    meta = extract_and_register_spatial_coords(adata, platform="xenium")
    assert meta["coord_source"] == "obsm"
    assert adata.obsm["spatial"].shape == (adata.n_obs, 2)


def test_extracts_from_obs_columns():
    adata = _mk_adata()
    adata.obs["x_centroid"] = [1.0, 2.0, 3.0, 4.0]
    adata.obs["y_centroid"] = [10.0, 20.0, 30.0, 40.0]
    meta = extract_and_register_spatial_coords(adata, platform="xenium")
    assert meta["coord_source"] == "obs"
    assert meta["coord_source_columns"] == ["x_centroid", "y_centroid"]
    assert np.allclose(adata.obsm["spatial"][:, 0], [1.0, 2.0, 3.0, 4.0])


def test_raises_when_obs_columns_missing():
    adata = _mk_adata()
    with pytest.raises(ValueError, match="Spatial coordinate columns not found"):
        extract_and_register_spatial_coords(adata, platform="xenium")


def test_raises_when_obs_not_numeric():
    adata = _mk_adata()
    adata.obs["x"] = ["a", "b", "c", "d"]
    adata.obs["y"] = [1, 2, 3, 4]
    with pytest.raises(ValueError, match="Failed to parse spatial coordinates as numeric"):
        extract_and_register_spatial_coords(adata, platform="xenium")


def test_raises_when_existing_spatial_shape_invalid():
    adata = _mk_adata()
    adata.obsm["spatial"] = np.array([[1.0], [2.0], [3.0], [4.0]])
    with pytest.raises(ValueError, match="must be shape"):
        extract_and_register_spatial_coords(adata, platform="xenium")


def test_extracts_from_separate_coordinate_file(tmp_path):
    adata = _mk_adata()
    adata.obs["barcode"] = [f"bc{i}" for i in range(adata.n_obs)]
    csv_path = tmp_path / "coords.csv"
    pd.DataFrame(
        {
            "barcode": [f"bc{i}" for i in range(adata.n_obs)],
            "x_centroid": [1.0, 2.0, 3.0, 4.0],
            "y_centroid": [10.0, 20.0, 30.0, 40.0],
        }
    ).to_csv(csv_path, index=False)
    meta = extract_and_register_spatial_coords_from_file(
        adata,
        coords_path=str(csv_path),
        join_key="barcode",
        platform="xenium",
        coords_format="csv",
    )
    assert meta["coord_source"] == "file"
    assert np.allclose(adata.obsm["spatial"][:, 0], [1.0, 2.0, 3.0, 4.0])


def test_separate_coordinate_file_join_key_mismatch(tmp_path):
    adata = _mk_adata()
    adata.obs["barcode"] = [f"bc{i}" for i in range(adata.n_obs)]
    csv_path = tmp_path / "coords.csv"
    pd.DataFrame(
        {
            "cell_id": [f"cell{i}" for i in range(adata.n_obs)],
            "x": [1.0, 2.0, 3.0, 4.0],
            "y": [10.0, 20.0, 30.0, 40.0],
        }
    ).to_csv(csv_path, index=False)
    with pytest.raises(ValueError, match="No coordinates matched"):
        extract_and_register_spatial_coords_from_file(
            adata,
            coords_path=str(csv_path),
            join_key="barcode",
            platform="xenium",
            coords_format="csv",
        )


def test_separate_coordinate_file_multisample_with_sample_key(tmp_path):
    adata = _mk_adata()
    adata.obs["barcode"] = ["bc1", "bc2", "bc1", "bc2"]
    adata.obs["sample"] = ["s1", "s1", "s2", "s2"]
    csv_path = tmp_path / "coords_multi.csv"
    pd.DataFrame(
        {
            "barcode": ["bc1", "bc2", "bc1", "bc2"],
            "sample": ["s1", "s1", "s2", "s2"],
            "x": [1.0, 2.0, 101.0, 102.0],
            "y": [10.0, 20.0, 110.0, 120.0],
        }
    ).to_csv(csv_path, index=False)
    meta = extract_and_register_spatial_coords_from_file(
        adata,
        coords_path=str(csv_path),
        join_key="barcode",
        sample_key="sample",
        platform="xenium",
        coords_format="csv",
    )
    assert meta["coord_source"] == "file"
    assert np.allclose(adata.obsm["spatial"][:, 0], [1.0, 2.0, 101.0, 102.0])


def test_separate_coordinate_file_multisample_without_sample_key_fails(tmp_path):
    adata = _mk_adata()
    adata.obs["barcode"] = ["bc1", "bc2", "bc1", "bc2"]
    csv_path = tmp_path / "coords_multi.csv"
    pd.DataFrame(
        {
            "barcode": ["bc1", "bc2", "bc1", "bc2"],
            "sample": ["s1", "s1", "s2", "s2"],
            "x": [1.0, 2.0, 101.0, 102.0],
            "y": [10.0, 20.0, 110.0, 120.0],
        }
    ).to_csv(csv_path, index=False)
    with pytest.raises(ValueError, match="Provide spatial_sample_key"):
        extract_and_register_spatial_coords_from_file(
            adata,
            coords_path=str(csv_path),
            join_key="barcode",
            platform="xenium",
            coords_format="csv",
        )
