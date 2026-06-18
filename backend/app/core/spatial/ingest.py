from __future__ import annotations

from datetime import datetime, timezone
import gzip
import io
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import numpy as np
import pandas as pd


def _resolve_obs_column_pair(adata: Any) -> Tuple[Optional[str], Optional[str]]:
    candidates = [
        ("x_centroid", "y_centroid"),
        ("x", "y"),
        ("x_location", "y_location"),
    ]
    lower_to_original = {str(col).lower(): str(col) for col in adata.obs.columns}
    for x_name, y_name in candidates:
        x_col = lower_to_original.get(x_name)
        y_col = lower_to_original.get(y_name)
        if x_col and y_col:
            return x_col, y_col
    return None, None


def _validate_spatial_matrix(coords: np.ndarray, n_obs: int) -> None:
    if coords.ndim != 2 or coords.shape[1] != 2:
        raise ValueError(
            f"Spatial coordinates must be shape (n_obs, 2), got {tuple(coords.shape)}"
        )
    if coords.shape[0] != n_obs:
        raise ValueError(
            f"Spatial coordinates row count mismatch: n_obs={n_obs}, coords={coords.shape[0]}"
        )
    if not np.isfinite(coords).any():
        raise ValueError("Spatial coordinates are all non-finite values.")


def _resolve_coord_columns_from_df(df: pd.DataFrame) -> Tuple[Optional[str], Optional[str]]:
    candidates = [
        ("x_centroid", "y_centroid"),
        ("x", "y"),
        ("x_location", "y_location"),
    ]
    lower_to_original = {str(col).lower(): str(col) for col in df.columns}
    for x_name, y_name in candidates:
        x_col = lower_to_original.get(x_name)
        y_col = lower_to_original.get(y_name)
        if x_col and y_col:
            return x_col, y_col
    return None, None


def _read_coords_table(path: str, fmt: Optional[str] = None) -> pd.DataFrame:
    p = Path(path)
    if not p.exists():
        raise ValueError(f"Spatial coordinate file not found: {path}")
    fmt_norm = (fmt or "").strip().lower()
    name_lower = p.name.lower()
    if fmt_norm in ("", "auto"):
        if name_lower.endswith(".csv") or name_lower.endswith(".csv.gz"):
            fmt_norm = "csv"
        elif name_lower.endswith(".tsv") or name_lower.endswith(".tsv.gz") or name_lower.endswith(".txt") or name_lower.endswith(".txt.gz"):
            fmt_norm = "tsv"
        elif name_lower.endswith(".parquet") or name_lower.endswith(".parquet.gz"):
            fmt_norm = "parquet"
        else:
            fmt_norm = "csv"

    if fmt_norm == "csv":
        return pd.read_csv(path, compression="infer")
    if fmt_norm == "tsv":
        return pd.read_csv(path, sep="\t", compression="infer")
    if fmt_norm == "parquet":
        if name_lower.endswith(".parquet.gz"):
            with gzip.open(path, "rb") as f:
                raw = f.read()
            buf = io.BytesIO(raw)
            try:
                return pd.read_parquet(buf)
            except Exception:
                # Some datasets use .parquet.gz naming but actually store gzipped text tables.
                buf.seek(0)
                return pd.read_csv(buf, sep=None, engine="python")
        try:
            return pd.read_parquet(path)
        except Exception:
            # Fall back to delimiter sniffing for misnamed text tables.
            return pd.read_csv(path, sep=None, engine="python", compression="infer")
    raise ValueError(f"Unsupported spatial_coords_format: {fmt}")


def extract_and_register_spatial_coords_from_file(
    adata: Any,
    coords_path: str,
    platform: str = "xenium",
    join_key: str = "barcode",
    sample_key: Optional[str] = None,
    coords_format: Optional[str] = None,
) -> Dict[str, Any]:
    platform_lower = str(platform or "").strip().lower()
    if platform_lower != "xenium":
        raise ValueError(f"Unsupported spatial platform: {platform}")

    coords_df = _read_coords_table(coords_path, coords_format)
    if coords_df.empty:
        raise ValueError("Spatial coordinate file is empty.")

    x_col, y_col = _resolve_coord_columns_from_df(coords_df)
    if not x_col or not y_col:
        raise ValueError(
            "Coordinate file missing x/y columns. Expected one of: "
            "(x_centroid,y_centroid), (x,y), (x_location,y_location)."
        )

    join_key_norm = str(join_key or "barcode").strip()
    sample_key_norm = str(sample_key or "").strip()
    if join_key_norm.lower() in ("obs_names", "obs_name", "index"):
        left_ids = pd.Series(adata.obs_names.astype(str), index=adata.obs.index)
    elif join_key_norm in adata.obs.columns:
        left_ids = adata.obs[join_key_norm].astype(str)
    else:
        raise ValueError(
            f"Join key '{join_key_norm}' not found in AnnData obs columns. "
            "Use an existing obs column or 'obs_names'."
        )

    lower_to_original = {str(col).lower(): str(col) for col in coords_df.columns}
    right_key = lower_to_original.get(join_key_norm.lower())
    if not right_key:
        # Useful fallbacks for common coordinate tables
        for fallback in ("barcode", "cell_id", "cell", "obs_names"):
            right_key = lower_to_original.get(fallback)
            if right_key:
                break
    if not right_key:
        raise ValueError(
            f"Join key '{join_key_norm}' not found in coordinate file columns."
        )

    coords_df = coords_df.copy()
    coords_df[right_key] = coords_df[right_key].astype(str)
    left_df = pd.DataFrame({"_join": left_ids.values}, index=adata.obs.index)

    sample_file_col = None
    sample_obs_col = None
    if sample_key_norm:
        if sample_key_norm not in adata.obs.columns:
            raise ValueError(f"Sample key '{sample_key_norm}' not found in AnnData obs columns.")
        sample_obs_col = sample_key_norm
        left_df["_sample"] = adata.obs[sample_obs_col].astype(str).values

        lower_to_original = {str(col).lower(): str(col) for col in coords_df.columns}
        sample_file_col = lower_to_original.get(sample_key_norm.lower())
        if not sample_file_col:
            for fallback in ("sample", "batch", "library_id"):
                sample_file_col = lower_to_original.get(fallback)
                if sample_file_col:
                    break
        if not sample_file_col:
            raise ValueError(
                f"Sample key '{sample_key_norm}' not found in coordinate file columns."
            )
        coords_df[sample_file_col] = coords_df[sample_file_col].astype(str)
        coords_df = coords_df.drop_duplicates(subset=[sample_file_col, right_key], keep="first")
        merged = left_df.merge(
            coords_df[[sample_file_col, right_key, x_col, y_col]],
            left_on=["_sample", "_join"],
            right_on=[sample_file_col, right_key],
            how="left",
        )
    else:
        dup_count = int(coords_df.duplicated(subset=[right_key], keep=False).sum())
        if dup_count > 0:
            raise ValueError(
                f"Coordinate file has duplicated join key '{right_key}' ({dup_count} rows). "
                "Provide spatial_sample_key to disambiguate multi-sample data."
            )
        coords_df = coords_df.drop_duplicates(subset=[right_key], keep="first")
        merged = left_df.merge(
            coords_df[[right_key, x_col, y_col]],
            left_on="_join",
            right_on=right_key,
            how="left",
        )

    if merged[x_col].isna().all() or merged[y_col].isna().all():
        raise ValueError(
            f"No coordinates matched by join key '{join_key_norm}' (file column '{right_key}')"
            + (f" and sample key '{sample_key_norm}' (file column '{sample_file_col}')." if sample_key_norm else ".")
        )

    try:
        x = pd.to_numeric(merged[x_col], errors="raise").to_numpy(dtype=float)
        y = pd.to_numeric(merged[y_col], errors="raise").to_numpy(dtype=float)
    except Exception as exc:
        raise ValueError(
            f"Failed to parse numeric coordinates from file columns '{x_col}'/'{y_col}': {exc}"
        ) from exc

    coords = np.column_stack([x, y])
    _validate_spatial_matrix(coords, adata.n_obs)
    adata.obsm["spatial"] = coords
    meta = {
        "platform": "xenium",
        "coord_key": "spatial",
        "coord_source": "file",
        "coord_source_file": str(coords_path),
        "coord_source_columns": [x_col, y_col],
        "join_key": join_key_norm,
        "join_key_file_column": right_key,
        "sample_key": sample_key_norm or None,
        "sample_key_file_column": sample_file_col,
        "n_points": int(coords.shape[0]),
        "registered_at": datetime.now(timezone.utc).isoformat(),
    }
    adata.uns["spatial_meta"] = meta
    return meta


def extract_and_register_spatial_coords(adata: Any, platform: str = "xenium") -> Dict[str, Any]:
    platform_lower = str(platform or "").strip().lower()
    if platform_lower != "xenium":
        raise ValueError(f"Unsupported spatial platform: {platform}")

    if "spatial" in adata.obsm:
        coords = np.asarray(adata.obsm["spatial"], dtype=float)
        _validate_spatial_matrix(coords, adata.n_obs)
        adata.obsm["spatial"] = coords
        meta = {
            "platform": "xenium",
            "coord_key": "spatial",
            "coord_source": "obsm",
            "coord_source_columns": None,
            "n_points": int(coords.shape[0]),
            "registered_at": datetime.now(timezone.utc).isoformat(),
        }
        adata.uns["spatial_meta"] = meta
        return meta

    x_col, y_col = _resolve_obs_column_pair(adata)
    if not x_col or not y_col:
        raise ValueError(
            "Spatial coordinate columns not found. Expected one of: "
            "(x_centroid,y_centroid), (x,y), (x_location,y_location)."
        )

    try:
        x = pd.to_numeric(adata.obs[x_col], errors="raise").to_numpy(dtype=float)
        y = pd.to_numeric(adata.obs[y_col], errors="raise").to_numpy(dtype=float)
    except Exception as exc:
        raise ValueError(
            f"Failed to parse spatial coordinates as numeric from columns '{x_col}' and '{y_col}': {exc}"
        ) from exc

    coords = np.column_stack([x, y])
    _validate_spatial_matrix(coords, adata.n_obs)

    adata.obsm["spatial"] = coords
    meta = {
        "platform": "xenium",
        "coord_key": "spatial",
        "coord_source": "obs",
        "coord_source_columns": [x_col, y_col],
        "n_points": int(coords.shape[0]),
        "registered_at": datetime.now(timezone.utc).isoformat(),
    }
    adata.uns["spatial_meta"] = meta
    return meta
