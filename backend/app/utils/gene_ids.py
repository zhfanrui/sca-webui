from __future__ import annotations

from typing import Dict, Iterable, List, Optional, Sequence
import json
from pathlib import Path
import sqlite3
from urllib import request
from urllib.error import URLError, HTTPError

import anndata as ad
import pandas as pd


GENE_NAME_COLUMN_CANDIDATES: Sequence[str] = (
    "gene_name",
    "gene_symbol",
    "symbol",
    "feature_name",
    "features",
)

GENE_ID_DB_PATH = Path(__file__).parent.parent.parent / "data" / "gene_id_symbol.db"
MYGENE_QUERY_URL = "https://mygene.info/v3/query"


def _preferred_gene_name_column(adata: ad.AnnData) -> Optional[str]:
    by_lower = {str(col).lower(): str(col) for col in adata.var.columns}
    for name in GENE_NAME_COLUMN_CANDIDATES:
        real = by_lower.get(name.lower())
        if real:
            return real
    return None


def _clean_token(value: object) -> str:
    text = str(value).strip()
    if not text or text.lower() in {"nan", "none"}:
        return ""
    return text


def _ensembl_base(token: str) -> str:
    if "." in token:
        token = token.split(".", 1)[0]
    return token.strip()


def _infer_species_from_ids(ids: Iterable[str]) -> Optional[str]:
    has_human = False
    has_mouse = False
    for raw in ids:
        base = _ensembl_base(_clean_token(raw)).upper()
        if base.startswith("ENSG"):
            has_human = True
        elif base.startswith("ENSMUSG"):
            has_mouse = True
    if has_human and has_mouse:
        return "human,mouse"
    if has_human:
        return "human"
    if has_mouse:
        return "mouse"
    return None


def _ensure_mapping_db() -> None:
    GENE_ID_DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(str(GENE_ID_DB_PATH)) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS gene_id_map (
                ensembl_id TEXT PRIMARY KEY,
                symbol TEXT NOT NULL
            )
            """
        )
        conn.commit()


def _load_from_db(ensembl_ids: List[str]) -> Dict[str, str]:
    if not ensembl_ids:
        return {}
    _ensure_mapping_db()
    placeholders = ",".join(["?"] * len(ensembl_ids))
    with sqlite3.connect(str(GENE_ID_DB_PATH)) as conn:
        rows = conn.execute(
            f"SELECT ensembl_id, symbol FROM gene_id_map WHERE ensembl_id IN ({placeholders})",
            ensembl_ids,
        ).fetchall()
    return {str(k): str(v) for k, v in rows if str(v).strip()}


def _save_to_db(mapping: Dict[str, str]) -> None:
    if not mapping:
        return
    _ensure_mapping_db()
    rows = [(str(k), str(v)) for k, v in mapping.items() if str(v).strip()]
    if not rows:
        return
    with sqlite3.connect(str(GENE_ID_DB_PATH)) as conn:
        conn.executemany(
            "INSERT OR REPLACE INTO gene_id_map (ensembl_id, symbol) VALUES (?, ?)",
            rows,
        )
        conn.commit()


def _query_mygene_symbols(ids: List[str], species: Optional[str]) -> Dict[str, str]:
    """
    Query mygene.info in batches and return mapping {ENSEMBL_BASE -> SYMBOL}.
    """
    if not ids:
        return {}
    mapping: Dict[str, str] = {}
    batch_size = 500

    for i in range(0, len(ids), batch_size):
        batch = ids[i:i + batch_size]
        payload = {
            "q": ",".join(batch),
            "scopes": "ensembl.gene",
            "fields": "symbol",
            "species": species or "human,mouse",
            "size": len(batch),
        }
        data = json.dumps(payload).encode("utf-8")
        req = request.Request(
            MYGENE_QUERY_URL,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with request.urlopen(req, timeout=20) as resp:
                body = resp.read().decode("utf-8")
            items = json.loads(body)
            if not isinstance(items, list):
                continue
            for item in items:
                if not isinstance(item, dict):
                    continue
                q = _ensembl_base(str(item.get("query", "")).strip())
                symbol = str(item.get("symbol", "")).strip()
                if q and symbol:
                    mapping[q.upper()] = symbol
        except (HTTPError, URLError, TimeoutError, json.JSONDecodeError):
            # Network/API issues should degrade gracefully.
            continue
    return mapping


def _map_ensembl_ids_to_symbols(ids: List[str]) -> Dict[str, str]:
    """
    Returns mapping from original token to symbol for resolvable Ensembl-like IDs.
    """
    species = _infer_species_from_ids(ids)

    bases: List[str] = []
    for raw in ids:
        token = _clean_token(raw)
        if not token:
            continue
        base = _ensembl_base(token).upper()
        if base.startswith("ENSG") or base.startswith("ENSMUSG"):
            bases.append(base)

    unique_bases = sorted(set(bases))
    db_hits = _load_from_db(unique_bases)
    missing = [b for b in unique_bases if b not in db_hits]
    if missing:
        fetched = _query_mygene_symbols(missing, species)
        if fetched:
            db_hits.update(fetched)
            _save_to_db(fetched)

    resolved: Dict[str, str] = {}
    for raw in ids:
        token = _clean_token(raw)
        if not token:
            continue
        base = _ensembl_base(token).upper()
        symbol = db_hits.get(base, "")
        if symbol:
            resolved[token] = symbol
    return resolved


def normalize_adata_gene_names(adata: ad.AnnData) -> Dict[str, object]:
    """
    Convert adata.var_names to gene-name-like identifiers during ingestion.
    Keeps original var_names in adata.var['original_gene_id'].
    """
    old_names = [str(v) for v in adata.var_names]
    col = _preferred_gene_name_column(adata)

    new_names: List[str] = []
    changed = 0
    non_empty = 0
    source = None

    if col:
        series = adata.var[col].astype(str).map(_clean_token)
        for old, candidate in zip(old_names, series.tolist()):
            if candidate:
                new_names.append(candidate)
                non_empty += 1
                if candidate != old:
                    changed += 1
            else:
                new_names.append(old)
        source = col
    else:
        mapped = _map_ensembl_ids_to_symbols(old_names)
        for old in old_names:
            candidate = mapped.get(old, "")
            if candidate:
                new_names.append(candidate)
                non_empty += 1
                if candidate != old:
                    changed += 1
            else:
                new_names.append(old)
        source = "mygene_ensembl"

    if non_empty == 0:
        reason = "empty_gene_name_column" if col else "no_resolvable_ensembl_ids"
        return {"changed": False, "reason": reason, "source_column": source}
    if changed == 0:
        return {"changed": False, "reason": "already_gene_names", "source_column": source}

    if "original_gene_id" not in adata.var.columns:
        adata.var["original_gene_id"] = old_names

    adata.var_names = pd.Index(new_names)
    # Ensure uniqueness after conversion to symbols/names.
    adata.var_names_make_unique()
    return {
        "changed": True,
        "source_column": source,
        "n_genes": len(old_names),
        "n_changed": changed,
        "n_non_empty_source": non_empty,
    }
