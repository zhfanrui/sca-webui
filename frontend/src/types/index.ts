export interface Project {
  id: string
  name: string
  created_at: string
  updated_at: string
  data_path: string
  n_cells: number
  n_genes: number
  status: 'created' | 'uploaded' | 'metadata' | 'qc' | 'normalized' | 'pca' | 'neighbors' | 'umap' | 'completed'
  current_step: number
  analysis_history: { step: string; params: any; timestamp: string }[]
  obs_keys?: string[]  // Available observation column names
  species?: 'human' | 'mouse' | 'unknown' | string
  // Batch tracking for merged projects
  batch_key?: string
  source_projects?: string[]
  merge_params?: {
    join: string
    batch_categories: string[]
    n_common_genes: number
    n_total_genes: number
    warnings: string[]
  }
  modality?: 'single_cell' | 'spatial'
  spatial_platform?: string | null
  has_spatial_coords?: boolean
  spatial_coord_key?: string | null
}

export interface AnalysisStep {
  name: string
  description: string
  completed: boolean
  params: Record<string, any>
}

export interface PlotData {
  data: any[]
  layout: any
  total_cells?: number
  plotted_cells?: number
  downsampled?: boolean
  table_columns?: Array<{ key: string; label: string }>
  table_rows_all?: Record<string, any>[]
}

export interface Embedding {
  name: string
  dimensions: number
  cells: string[]
  coordinates: number[][]
}

export interface CellMetadata {
  [key: string]: (string | number | boolean)[]
}

export interface ExplorerData {
  embeddings: Record<string, number[][]>
  obs: Record<string, (string | number)[]>
  total_cells: number
  plotted_cells: number
}

export interface AnnotationContext {
  source_column: string
  metric: string
  clusters: string[]
  centroids: Record<string, [number, number]>
  nearest_neighbors: Record<string, Array<{ cluster: string; distance: number }>>
  distance_matrix: Record<string, Record<string, number>>
  marker_top_n: number
  markers: Record<string, string[]>
  warnings?: string[]
}

export interface WorkflowConfig {
  version: string
  project_name: string
  created_at: string
  data: {
    file_path: string
    format: string
    n_cells: number
    n_genes: number
  }
  pipeline: PipelineStep[]
  visualization: {
    default_embedding: string
    color_by: string
    palette: string
  }
}

export interface PipelineStep {
  step: string
  name: string
  params: Record<string, any>
}


export interface ExportCodeOptions {
  format: 'python' | 'notebook'
  steps?: string[]
  include_comments?: boolean
}

export interface FilterState {
  categorical: Record<string, string[]>
  numerical: Record<string, { min?: number, max?: number }>
}

export interface DataCheckResult {
  has_data: boolean
  n_cells: number
  n_genes: number
  status: string
  modality?: 'single_cell' | 'spatial'
  spatial_platform?: string | null
  has_spatial_coords?: boolean
  available_embeddings: string[]
  available_obs_columns: { name: string; dtype: string; is_numeric: boolean }[]
  available_layers: string[]
  analysis_complete: boolean
  error?: string
}

export type AnalysisKind = 'plot' | 'de' | 'enrichment' | 'spatial_proximity'

export interface AnalysisTableColumn {
  key: string
  label: string
}

export interface AnalysisStyleContext {
  project_id: string
  plot_key: string
  plot_type: string
  analysis_kind: AnalysisKind
  categorical_column?: string
  continuous_feature?: string
  shared_across_groups?: boolean
}

export interface PlotSessionOverride {
  categorical_colors?: Record<string, string>
  bar_border?: {
    color?: string
    width?: number
  }
  continuous?: {
    colorscale?: string
    reverse?: boolean
    cmin?: number | null
    cmax?: number | null
  }
  order?: {
    x?: string[]
    y?: string[]
    hue?: string[]
  }
}

export interface ProjectDisplayConfig {
  base_palette: {
    categorical: Record<string, Record<string, string>>
    continuous: Record<string, { scale?: string; reverse?: boolean }>
  }
}

export interface AnalysisBundle {
  kind: AnalysisKind
  title: string
  meta?: string
  viz: {
    mode?: 'single' | 'grouped'
    plot?: { data: any[]; layout: any }
    groupedPlots?: Record<string, { data: any[]; layout: any }>
    defaultGroup?: string
  }
  table: {
    columns: AnalysisTableColumn[]
    rows_top?: Record<string, any>[]
    rows_all: Record<string, any>[]
    top_n: number
    total_rows: number
  }
  download: {
    filename: string
    csv_builder_key?: string
  }
  style_context?: AnalysisStyleContext
  warnings?: string[]
}

export interface SecondaryContent {
  type: 'analysis_bundle'
  payload: AnalysisBundle
}
