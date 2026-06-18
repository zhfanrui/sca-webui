# Backend Call Logic and Function Audit Map

This document summarizes backend call flow and internal logic of each function for issue inspection.

## 1) Global Call Flow

- App entry: `main.py`
- Routers registered:
  - `/api/projects` -> `app/api/projects.py`
  - `/api/projects` -> `app/api/analysis.py`
  - `/api/projects` -> `app/api/plots.py`
  - `/api/projects` -> `app/api/export.py`
  - `/api/projects` -> `app/api/data_check.py`
  - `/api/projects` -> `app/api/data_keys.py`
  - `/api/projects` -> `app/api/markers.py`
  - `/api/projects` -> `app/api/annotation.py`
  - `/api/settings` -> `app/api/settings.py`

Core dependency chain:
- API layer -> `project_service` / `settings_service`
- API layer -> `utils/file_handlers.py` (load path + read AnnData)
- API analysis routes -> `core/analysis/*.py`
- API plot routes -> `core/plots/*.py`
- API export routes -> `core/export/*.py`
- subset/merge routes -> `utils/subset.py`, `utils/merge_utils.py`

Data path resolution priority:
1. `backend/data/<project_id>/data.h5ad` (processed copy)
2. `project.data_path`
3. `project.source_paths[*]`

## 2) Route-Level Call Chains

### 2.1 Projects API (`app/api/projects.py`)

- `GET /api/projects` -> `list_projects`
  - `project_service.get_all_projects()`

- `POST /api/projects` -> `create_project`
  - `project_service.create_project(name)`

- `GET /api/projects/{project_id}` -> `get_project`
  - `project_service.get_project`
  - `get_adata_path` -> `read_adata(backed='r')` (read mode: backed read-only)
  - refresh `obs_keys/species/n_cells/n_genes/data_path`
  - `project_service.update_project`

- `DELETE /api/projects/{project_id}` -> `delete_project`
  - `project_service.delete_project`

- `POST /api/projects/import` -> `import_project`
  - parse yaml -> `project_service.import_project_config`

- `GET /api/projects/browse/directories` -> `get_data_directories`
  - `settings_service.get_settings`

- `GET /api/projects/browse/files` -> `browse_files`
  - resolve directory from settings
  - detect 10x triads in folder/subfolders (`_discover_10x_triads`)
  - scan regular files and detect format (`get_file_format`)
  - return sorted file list

- `POST /api/projects/{project_id}/upload` -> `upload_data`
  - detect format (`get_file_format`)
  - read matrix/data (`read_adata`) (read mode: in-memory)
  - for mtx: infer sample from barcode suffix and write canonical `data.h5ad`
  - update project metadata/status/source

- `POST /api/projects/{project_id}/upload-multiple` -> `upload_multiple_data`
  - validate file list and labels
  - read each file (`read_adata`) (read mode: in-memory)
  - compatibility check (`validate_merge_compatibility`)
  - merge (`merge_anndata_objects`)
  - write merged `data.h5ad`
  - update project metadata

- `POST /api/projects/{project_id}/subset` -> `create_subset_project`
  - load parent adata (`read_adata(..., backed='r')`) (read mode: backed read-only)
  - filter (`apply_subset`)
  - create new project + write subset h5ad
  - clear `obsm/varm/uns` from subset file
  - update new project metadata + provenance

- `POST /api/projects/merge` -> `merge_projects`
  - load multiple project adata (read mode: in-memory)
  - compatibility check + merge
  - create new project and write merged data
  - update merge metadata + provenance

### 2.2 Analysis API (`app/api/analysis.py`)

Shared helper flow:
- `load_adata` -> `get_adata_path` -> `read_adata` (default read mode: backed `'r'`)
- `load_original_adata` -> prefer raw source path (not processed copy) (read mode: backed `'r'`)
- `run_previous_steps` replays history in order: metadata -> qc -> normalize -> pca -> umap (starts backed, converts to memory before replay)

Routes:
- `POST /analysis/metadata` -> `analyze_metadata`
  - load current adata via `load_adata` (read mode: backed `'r'`), then `to_memory()`
  - apply metadata remap/assignment (`apply_metadata_updates`)
  - save `data.h5ad`
  - update project status/history

- `POST /analysis/qc` -> `analyze_qc`
  - choose processed/raw path (`load_adata`/`load_original_adata`, both backed `'r'`)
  - optionally reapply metadata history
  - convert to memory before mutation
  - if `skip`: compute qc metrics only
  - else run `run_qc`
  - save + update status/history

- `POST /analysis/normalize` -> `analyze_normalize`
  - load processed if status >= qc else replay previous steps (backed `'r'` then in-memory for compute)
  - run `run_normalization`
  - save + update status/history

- `POST /analysis/pca` -> `analyze_pca`
  - load processed if status >= normalized else replay (backed `'r'` then in-memory for compute)
  - run `run_pca`
  - save + update status/history

- `POST /analysis/umap` -> `analyze_umap`
  - load processed if status >= pca else replay (backed `'r'` then in-memory for compute)
  - run `run_umap_clustering`
  - save + update status/history

- `POST /analysis/annotate` -> `analyze_annotate`
  - load processed if status >= umap else replay (backed `'r'` then in-memory for compute)
  - run `run_annotation`
  - save + update status/history (status -> completed)

### 2.3 Plots API (`app/api/plots.py`)

- `GET /search-genes` -> `search_genes`
  - load adata (read mode: backed `'r'`)
  - prefix/contains search on `adata.var_names`

- `POST /plot/{plot_type}` -> `get_plot`
  - load adata (read mode: backed `'r'`)
  - optional filter handling:
    - embedding plots: keep all cells, pass boolean mask for gray background
    - non-embedding plots: actually subset adata
  - optional downsample (`settings.plot_max_points`)
  - convert subset/downsample to in-memory when needed (`to_memory`)
  - qc plot path recomputes qc metrics for current `mt_prefix`
  - dispatch to core plot builders:
    - `create_embedding_plot`
    - `create_qc_violin_plot`
    - `create_qc_scatter_plot`
    - `create_pca_variance_plot`
    - `create_pca_scatter_plot`
    - `create_barplot`
    - `create_dotplot`
    - `create_comparison_dotplot`
    - `create_violin_plot`
  - sanitize NaN/Inf for json

- `GET /explorer-data` -> `get_explorer_data`
  - load adata (read mode: backed `'r'`)
  - downsample to `settings.explorer_max_points`
  - materialize sampled object in memory (`to_memory`/`copy`)
  - return embeddings (X_*) + obs table

### 2.4 Data Meta APIs

- `data_check.py`
  - `/check-data`: data/embeddings/obs/layers availability + analysis_complete (read mode: backed `'r'`)
  - `/embeddings`: list available embeddings and dimensions (read mode: backed `'r'`)
  - `/obs-columns`: list obs columns and numeric flag (read mode: backed `'r'`)
  - `/column/{name}/values`: unique values (read mode: backed `'r'`)

- `data_keys.py`
  - `/data-keys`: summarized keys/shapes across obs/var/obsm/varm/layers/uns/obsp/varp (read mode: backed `'r'`)
  - `/obs-values/{column}`: unique values (+ leiden annotation hints) (read mode: backed `'r'`)
  - `/obs-map`: majority-vote source->target mapping (read mode: backed `'r'`)

- `annotation.py`
  - `/annotation/context`: cluster list, centroid distance matrix, nearest clusters, top markers (read mode: backed `'r'`, fallback `to_memory` when ranking is missing)

- `markers.py`
  - `/markers/species`: detect species and return filtered marker dictionary (read mode: backed `'r'`)
  - `/markers/cluster`: top markers from `rank_genes_groups` (read mode: backed `'r'`, may `to_memory` to compute ranking)
  - `/markers/differential`: differential expression on subset (single mode or loop mode) (read mode: backed `'r'` -> forced `to_memory`)

### 2.5 Export API (`app/api/export.py`)

- `/export/config` -> `generate_workflow_config`
- `/export/code` -> `generate_python_script` or `generate_notebook`

### 2.6 Settings API (`app/api/settings.py`)

- `GET /api/settings` -> `settings_service.get_settings`
- `PUT /api/settings` -> `settings_service.save_settings`

## 3) Function Internal Logic (by File)

### 3.1 `main.py`

- `lifespan`: startup/shutdown logging only.
- `health_check`: returns static status/version.

### 3.2 `app/services/project_service.py`

- `_ensure_data_dir`: create `backend/data`.
- `_ensure_projects_file`: initialize `projects.json` if missing.
- `_load_projects`: read json dict.
- `_save_projects`: persist dict to json.
- `create_project`: create ID, initialize model, persist, create project folder.
- `get_project`: read one by ID -> `Project`.
- `get_all_projects`: read all -> `List[Project]`.
- `update_project`: touch `updated_at`, overwrite in json.
- `import_project_config`: map yaml fields into a new project and status/history.
- `delete_project`: remove json entry and delete folder recursively.
- `get_project_dir`: return `DATA_DIR/<id>`.

### 3.3 `app/services/settings_service.py`

- `_dedupe_dirs`: trim + de-duplicate directory list.
- `_default_settings`: construct default browse/plot/annotation settings.
- `_ensure_settings_file`: initialize settings json.
- `get_settings`: load settings with fallback/default guards.
- `save_settings`: normalize values and enforce min/max boundaries before save.

### 3.4 `app/utils/file_handlers.py`

- `get_source_paths`: get `project.source_paths` as strings.
- `get_adata_path`: path fallback chain (processed -> data_path -> source_paths).
- `get_file_format`: detect directory/file format (h5ad/10x_h5/loom/mtx/csv).
- `read_adata`: format-based read dispatcher with `.h5` fallback and diagnostics.
  - caller-controlled mode via `backed` parameter (`'r'` backed read-only or in-memory when `None`).
- `subsample_adata`: random cell-level subsampling copy.

### 3.5 `app/utils/subset.py`

- `apply_subset`: apply mask and return `adata[mask]` view.
- `get_subset_mask`: combine categorical and numerical filters into bool list.

### 3.6 `app/utils/merge_utils.py`

- `merge_anndata_objects`: add batch column and `ad.concat` merge.
- `validate_merge_compatibility`: compute overlap ratios and imbalance warnings.

### 3.7 `app/utils/species.py`

- `detect_species`: heuristic by gene name casing ratio.

### 3.8 `app/core/analysis/*.py`

- `resolve_mt_prefix`: fallback `MT-` -> `mt-` when needed.
- `run_qc`: filter cells/genes, compute mt metrics, apply thresholds.
- `run_normalization`: normalize total/log1p/HVG selection.
- `run_pca`: scale, sanitize NaN, PCA, optional harmony/combat correction.
- `run_umap_clustering`: neighbors -> leiden -> umap -> rank genes.
  - does not read data itself; if input is backed it has explicit in-function handling for ranking.
- `run_annotation`: map cluster IDs to `cell_type` category.

### 3.9 `app/core/plots/*.py`

- `create_embedding_plot`: scattergl with filter mask split (background + foreground), categorical/continuous coloring.
- `create_qc_violin_plot`: 3-metric violin subplots.
- `create_qc_scatter_plot`: total_counts vs genes/mt scatter subplots.
- `create_pca_variance_plot`: variance ratio line plot.
- `create_pca_scatter_plot`: PC1/PC2 scatter with optional color.
- `create_barplot`: proportion bars by groupby (+ optional hue stack).
- `create_dotplot`: mean expression + pct-expressing dot size/color encoding.
- `create_comparison_dotplot`: two-category comparison grid for one gene.
- `create_violin_plot`: expression violin by group.
- `create_umap_plot` (`plots/umap.py`): legacy compatibility wrapper forwarding to `embedding.create_umap_plot`.

### 3.10 `app/core/export/*.py`

- `generate_workflow_config`: export project + pipeline yaml.
- `_get_ordered_steps`: latest params per step in canonical order.
- `generate_python_script`: assemble runnable script by selected steps.
- `generate_*_code`: emit code snippet per pipeline step.
- `generate_notebook`: assemble Jupyter notebook JSON.

### 3.11 `app/api/analysis.py` Helpers

- `_safe_assign_obs_value`: safe write for categorical columns (add category first).
- `apply_metadata_updates`: supports remap mode and assignment mode.
- `load_adata`: read effective data source (default mode: backed `'r'`, configurable).
- `load_original_adata`: prefer original raw source (mode: backed `'r'`).
- `save_adata`: always write `backend/data/<id>/data.h5ad`.
- `run_previous_steps`: replay previous saved step params (starts backed from raw loader, then `to_memory` before step mutation).

### 3.12 `app/api/projects.py` Helpers

- `_match_first_existing`: find first existing candidate file.
- `_discover_10x_triads`: discover mtx/barcodes/features triads by prefix.
- `_display_prefix`: cleanup prefix for UI display.
- `format_file_size`: human-readable size.
- `_extract_barcode_suffixes`: parse `-<num>` suffix from barcode names.
- `_assign_sample_from_barcodes`: fill `obs[sample] = sample_<suffix>`.

### 3.13 `app/api/plots.py` Helpers

- `sanitize_for_json`: recursive NaN/Inf cleanup.
- `downsample_for_plotting`: deterministic downsample + sync filter mask.

### 3.14 `app/api/markers.py` Helper

- `_to_safe_float`: safe finite float conversion.

### 3.15 `app/api/data_keys.py` Helper

- `get_adata_keys`: summarize AnnData key-space and dimensions.

### 3.16 `app/api/annotation.py` Helper

- `_cluster_sort_key`: numeric-first cluster sorting.

## 4) Fast Checkpoints for Potential Problems

Use this checklist while reviewing:

- Resolved in this pass:
  - `app/api/data_check.py:get_column_values` now preserves upstream `HTTPException` (no accidental 404->500 conversion).
  - `app/api/data_keys.py:get_obs_values` now preserves upstream `HTTPException` (no accidental 400/404->500 conversion).
  - `app/models/project.py` duplicate `ExportResponse` definition removed.
  - `app/core/plots/umap.py:create_umap_plot` turned into a wrapper over `app/core/plots/embedding.py` to avoid logic drift.
  - `app/api/analysis.py` analysis history timestamps now use append-time `datetime.now().isoformat()`.
  - `app/api/projects.py:create_subset_project` now preserves `HTTPException` (e.g., empty subset remains 400 instead of becoming 500).

- Path consistency:
  - Does every API use `get_adata_path` vs raw path intentionally?
  - Are processed/raw fallback choices aligned with expected behavior?

- Backed mode safety:
  - Any place writing/modifying backed objects without `to_memory()` where needed?

- Exception handling:
  - Keep checking for `except Exception` blocks that may unintentionally wrap `HTTPException` into 500.

- Performance/memory:
  - DE and plotting code often materializes to memory; verify behavior on very large datasets.

- Species heuristic:
  - `detect_species` is casing-based only; ambiguous datasets may be mislabeled.
