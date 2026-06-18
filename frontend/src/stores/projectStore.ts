import { create } from 'zustand'
import type {
  Project,
  AnalysisStep,
  PlotData,
  FilterState,
  DataCheckResult,
  ExplorerData,
  AnnotationContext,
  AnalysisBundle,
  AnalysisKind,
  ProjectDisplayConfig,
  PlotSessionOverride,
} from '../types'

interface ProjectState {
  // 项目列表
  projects: Project[]
  // 当前项目
  currentProject: Project | null
  // 分析步骤
  analysisSteps: AnalysisStep[]
  // 加载状态
  isLoading: boolean
  loadingStatus: string | null
  error: string | null
  dataCheck: DataCheckResult | null
  explorerData: ExplorerData | null
  isExplorerLoading: boolean
  speciesCache: Record<string, { species: string; markers: Record<string, string[]> }>
  displayConfigByProject: Record<string, ProjectDisplayConfig>
  sessionOverridesByPlotKey: Record<string, PlotSessionOverride>

  // 方法
  fetchProjects: () => Promise<void>
  createProject: (name: string) => Promise<Project>
  loadProject: (projectId: string) => Promise<void>
  deleteProject: (projectId: string) => Promise<void>
  uploadData: (projectId: string, file: File) => Promise<void>
  runAnalysisStep: (step: string, params: any) => Promise<void>
  getPlotData: (plotType: string, params?: any) => Promise<PlotData | null>
  fetchExplorerData: () => Promise<void>
  checkData: (projectId: string) => Promise<void>
  exportConfig: () => Promise<string>
  importConfig: (file: File) => Promise<Project>
  exportCode: (format: 'python' | 'notebook', steps?: string[]) => Promise<string>
  createSubset: (name: string, filters?: FilterState, preserveState?: boolean) => Promise<Project>
  mergeProjects: (projectIds: string[], name: string, batchKey?: string, join?: string) => Promise<Project>


  // Filtering
  activeFilters: FilterState
  setFilter: (type: 'categorical' | 'numerical', key: string, value: any) => void
  clearFilters: () => void

  // Plot Settings
  plotSettings: {
    embedding: string
    colorBy: string
  }
  setPlotSettings: (settings: Partial<{ embedding: string; colorBy: string }>) => void

  // Gene search
  searchGenes: (query: string) => Promise<string[]>
  previewGeneRegex: (pattern: string, mode?: string, ignoreCase?: boolean, limit?: number) => Promise<{
    matched_count: number
    kept_count: number
    total_genes: number
    genes: string[]
  }>
  // Fetch items from obs
  getObsValues: (column: string, limit?: number) => Promise<{ values: string[]; annotations?: Record<string, string>; counts?: Record<string, number> }>
  getObsMap: (sourceColumn: string, targetColumn: string) => Promise<{ mapping: Record<string, string> }>
  // Markers
  getClusterMarkers: (nTop?: number) => Promise<Record<string, any>>
  runDifferentialMarkers: (params: {
    subset_column: string
    subset_values: string[]
    loop_subset_groups?: boolean
    groupby_column: string
    group_a: string
    group_b?: string
    n_top?: number
    all_genes?: boolean
    method?: string
  }) => Promise<any>
  runFunctionalEnrichment: (params: {
    genes?: string[]
    genes_by_group?: Record<string, string[]>
    gene_sets?: string[]
    top_terms?: number
    adjusted_p_cutoff?: number
    min_genes?: number
    return_all_terms?: boolean
  }) => Promise<any>
  runSpatialProximity: (params: {
    cell_label_column?: string
    groupby_column?: string
    neighbor_mode?: 'knn' | 'radius' | 'both'
    k?: number
    radius?: number | null
    metrics?: Array<'nn_freq' | 'mean_nn_dist' | 'enrichment'>
    include_directed?: boolean
    include_undirected?: boolean
    min_cells_per_type?: number
    top_n_pairs?: number
    filters?: any
  }) => Promise<any>
  getProjectDisplayConfig: (projectId?: string) => Promise<ProjectDisplayConfig>
  saveProjectDisplayConfig: (config: ProjectDisplayConfig, projectId?: string) => Promise<ProjectDisplayConfig>
  setPlotSessionOverride: (plotKey: string, patch: PlotSessionOverride) => void
  resetPlotSessionOverride: (plotKey: string) => void
  resetAllPlotSessionOverrides: () => void
  runAnalysisAndBuildBundle: (kind: AnalysisKind, params: any) => Promise<AnalysisBundle>
  getSpeciesMarkers: (projectId?: string) => Promise<{ species: string; markers: Record<string, string[]> }>
  getAnnotationContext: (sourceColumn?: string, nNeighbors?: number, metric?: string, markerTopN?: number) => Promise<AnnotationContext>
}


const API_BASE = '/api'

const categoricalColor = (index: number) => {
  // Keep color palette aligned with backend embedding plot.
  const hue = (index * 137.508) % 360
  const sat = 62 + (index % 3) * 8
  const light = 42 + (index % 4) * 6
  return `hsl(${hue.toFixed(1)}, ${sat}%, ${light}%)`
}

const timestampTag = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

const safeName = (v: string) => String(v || '').replace(/[^a-zA-Z0-9._-]/g, '_')
const buildCsvFilename = (prefix: string, parts: Array<string | number | undefined | null>) => {
  const cleanParts = parts
    .map((p) => safeName(String(p ?? '')).slice(0, 40))
    .filter((p) => p.length > 0)
  return `${safeName(prefix)}_${cleanParts.join('_')}.csv`
}

const stableHash = (value: unknown) => {
  const text = JSON.stringify(value ?? {})
  let h = 0
  for (let i = 0; i < text.length; i += 1) {
    h = ((h << 5) - h + text.charCodeAt(i)) | 0
  }
  return Math.abs(h).toString(36)
}

const makePlotKey = (projectId: string, kind: AnalysisKind, plotType: string, subsetRef: unknown) => {
  return `${projectId}:${kind}:${plotType}:${stableHash(subsetRef)}`
}

const resolveEnrichmentGeneSets = (mode: string, species: string) => {
  const s = String(species || 'human').toLowerCase()
  if (mode === 'go_bp') return ['GO_Biological_Process_2023']
  if (mode === 'kegg') return [s === 'mouse' ? 'KEGG_2021_Mouse' : 'KEGG_2021_Human']
  if (mode === 'reactome') return ['Reactome_2022']
  return undefined
}

const toVolcanoPlot = (rows: Record<string, any>[], title: string) => {
  const sorted = [...rows].sort((a, b) => Number(a.pval_adj ?? Infinity) - Number(b.pval_adj ?? Infinity))
  const topSet = new Set(sorted.slice(0, 20).map(r => String(r.gene)))
  const x = rows.map(r => Number(r.logfc ?? 0))
  const y = rows.map(r => {
    const p = Number(r.pval_adj ?? 1)
    const pp = Number.isFinite(p) && p > 0 ? p : 1
    return -Math.log10(pp)
  })
  const colors = rows.map(r => (topSet.has(String(r.gene)) ? '#dc2626' : '#9ca3af'))
  return {
    data: [{
      type: 'scattergl',
      mode: 'markers',
      x,
      y,
      text: rows.map(r => String(r.gene ?? '')),
      marker: { size: 7, color: colors, opacity: 0.85 },
      hovertemplate: 'Gene=%{text}<br>logFC=%{x:.3f}<br>-log10(adj.P)=%{y:.3f}<extra></extra>',
    }],
    layout: {
      title,
      xaxis: { title: 'logFC', zeroline: true, automargin: true },
      yaxis: { title: '-log10(adj.P)', automargin: true },
      autosize: true,
      margin: { l: 60, r: 20, t: 50, b: 50 },
    },
  }
}

const toEnrichmentBarPlot = (rows: Record<string, any>[], title: string, topN = 20) => {
  const wrapText = (text: string, maxLen = 34) => {
    const source = String(text || '').trim()
    if (!source) return ''
    const parts = source.split(/\s+/)
    const lines: string[] = []
    let current = ''
    parts.forEach((p) => {
      const next = current ? `${current} ${p}` : p
      if (next.length > maxLen && current) {
        lines.push(current)
        current = p
      } else {
        current = next
      }
    })
    if (current) lines.push(current)
    return lines.join('<br>')
  }

  const sorted = [...rows]
    .sort((a, b) => Number(a.pval_adj ?? Infinity) - Number(b.pval_adj ?? Infinity))
    .slice(0, Math.max(1, Math.min(500, Number(topN || 20))))
  const colorValues = sorted.map(r => {
    const p = Number(r.pval_adj ?? r.pval ?? 1)
    const pp = Number.isFinite(p) && p > 0 ? p : 1
    return -Math.log10(pp)
  })
  return {
    data: [{
      type: 'bar',
      orientation: 'h',
      x: sorted.map(r => {
        const p = Number(r.pval_adj ?? 1)
        const pp = Number.isFinite(p) && p > 0 ? p : 1
        return -Math.log10(pp)
      }),
      y: sorted.map(r => wrapText(String(r.term ?? ''))),
      customdata: sorted.map(r => String(r.gene_set || 'Unknown')),
      marker: {
        color: colorValues,
        colorscale: 'YlOrRd',
        showscale: true,
        colorbar: { title: '-log10(adj.P)' },
      },
      hovertemplate: 'Term=%{y}<br>-log10(adj.P)=%{x:.3f}<br>Gene set=%{customdata}<extra></extra>',
      showlegend: false,
    }],
    layout: {
      title,
      xaxis: { title: '-log10(adj.P)', automargin: true },
      yaxis: { automargin: true, autorange: 'reversed' },
      autosize: true,
      margin: { l: 210, r: 20, t: 50, b: 45 },
      height: Math.max(420, sorted.length * 24 + 180),
    },
  }
}

const toGeneBarLoopPlots = (
  rows: Record<string, any>[],
  groupby: string,
  hue?: string,
) => {
  const byGene: Record<string, Record<string, any>[]> = {}
  rows.forEach((r) => {
    const gene = String(r?.gene || '')
    if (!gene) return
    if (!byGene[gene]) byGene[gene] = []
    byGene[gene].push(r)
  })
  const genes = Object.keys(byGene)
  const groupedPlots: Record<string, { data: any[]; layout: any }> = {}

  genes.forEach((gene) => {
    const list = byGene[gene] || []
    const groups = Array.from(new Set(list.map((r) => String(r.group || '')))).filter(Boolean)
    const hueVals = hue
      ? Array.from(new Set(list.map((r) => String(r.hue || '')))).filter(Boolean)
      : []

    if (hueVals.length > 0) {
      groupedPlots[gene] = {
        data: hueVals.map((h, idx) => ({
          type: 'bar',
          x: groups,
          y: groups.map((g) => {
            const row = list.find((r) => String(r.group || '') === g && String(r.hue || '') === h)
            return Number(row?.mean_expr ?? 0)
          }),
          name: h,
          marker: {
            color: categoricalColor(idx),
            line: { color: '#1f2937', width: 1 },
          },
        })),
        layout: {
          title: `${gene} by ${groupby} (hue: ${hue})`,
          xaxis: { title: groupby, automargin: true, showgrid: false },
          yaxis: { title: 'Mean Expression', automargin: true, showgrid: false },
          barmode: 'group',
          autosize: true,
          margin: { l: 80, r: 20, t: 60, b: 120 },
          legend: {
            orientation: 'h',
            y: -0.2,
            x: 0,
            yanchor: 'top',
            xanchor: 'left',
          },
        },
      }
    } else {
      groupedPlots[gene] = {
        data: [{
          type: 'bar',
          x: groups,
          y: groups.map((g) => {
            const row = list.find((r) => String(r.group || '') === g)
            return Number(row?.mean_expr ?? 0)
          }),
          name: 'Mean Expression',
          marker: {
            color: '#3b82f6',
            line: { color: '#1f2937', width: 1 },
          },
        }],
        layout: {
          title: `${gene} by ${groupby}`,
          xaxis: { title: groupby, automargin: true, showgrid: false },
          yaxis: { title: 'Mean Expression', automargin: true, showgrid: false },
          barmode: 'group',
          autosize: true,
          margin: { l: 80, r: 20, t: 60, b: 120 },
        },
      }
    }
  })

  return {
    groupedPlots,
    defaultGroup: genes[0] || '',
  }
}

const toSpatialProximitySplitBarPlots = (
  rows: Record<string, any>[],
  groupbyColumn?: string,
  topPairsPerPanel = 16,
) => {
  const numericRows = rows.filter((r) => Number.isFinite(Number(r?.value)))
  const directionRows = numericRows.some((r) => String(r?.direction || '') === 'undirected')
    ? numericRows.filter((r) => String(r?.direction || '') === 'undirected')
    : numericRows

  const metricPriority = ['enrichment', 'nn_freq', 'mean_nn_dist']
  let selected = directionRows
  for (const metric of metricPriority) {
    const candidate = directionRows.filter((r) => String(r?.metric || '') === metric)
    if (candidate.length > 0) {
      selected = candidate
      break
    }
  }
  const hasKnn = selected.some((r) => String(r?.mode || '') === 'knn')
  if (hasKnn) {
    selected = selected.filter((r) => String(r?.mode || '') === 'knn')
  }

  const groups = Array.from(new Set(selected.map((r) => String(r?.group || 'all'))))
  const metricLabel = String(selected[0]?.metric || '')
  const modeLabel = String(selected[0]?.mode || '')
  const directionLabel = String(selected[0]?.direction || '')
  const groupLabel = String(groupbyColumn || 'group')

  const buildPanel = (pivot: 'source' | 'target', value: string) => {
    const counter = pivot === 'source' ? 'target' : 'source'
    const panelRows = selected.filter((r) => String(r?.[pivot] || '') === value)
    const counterpartScores = new Map<string, number>()
    panelRows.forEach((r) => {
      const name = String(r?.[counter] || '')
      if (!name) return
      counterpartScores.set(name, Math.max(Number(counterpartScores.get(name) ?? -Infinity), Number(r?.value ?? 0)))
    })
    const xCats = Array.from(counterpartScores.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, Math.max(1, Math.min(40, Number(topPairsPerPanel || 16))))
      .map(([name]) => name)

    const traces = groups.map((g, idx) => ({
      type: 'bar',
      name: g,
      x: xCats,
      y: xCats.map((cat) => {
        const row = panelRows.find((r) => String(r?.group || 'all') === g && String(r?.[counter] || '') === cat)
        return Number(row?.value ?? 0)
      }),
      marker: {
        color: categoricalColor(idx),
        line: { color: '#1f2937', width: 1 },
      },
      hovertemplate: `${pivot}=${value}<br>${counter}=%{x}<br>${groupLabel}=%{fullData.name}<br>Value=%{y:.4f}<extra></extra>`,
    }))

    return {
      data: traces,
      layout: {
        title: `Spatial Proximity by ${pivot}: ${value}`,
        xaxis: { title: counter, automargin: true, showgrid: false },
        yaxis: {
          title: metricLabel || 'value',
          automargin: true,
          showgrid: false,
          zeroline: false,
        },
        barmode: 'group',
        autosize: true,
        margin: { l: 75, r: 20, t: 60, b: 110 },
        legend: {
          title: { text: groupLabel },
          orientation: 'h',
          y: -0.25,
          x: 0,
          yanchor: 'top',
          xanchor: 'left',
        },
        annotations: [{
          text: `metric=${metricLabel || '-'} | mode=${modeLabel || '-'} | direction=${directionLabel || '-'}`,
          showarrow: false,
          xref: 'paper',
          yref: 'paper',
          x: 0,
          y: 1.14,
          xanchor: 'left',
          yanchor: 'bottom',
          font: { size: 11, color: '#64748b' },
        }],
      },
    }
  }

  const sources = Array.from(new Set(selected.map((r) => String(r?.source || '')).filter(Boolean)))
  const targets = Array.from(new Set(selected.map((r) => String(r?.target || '')).filter(Boolean)))
  const groupedPlots: Record<string, { data: any[]; layout: any }> = {}
  sources.forEach((s) => {
    groupedPlots[`source: ${s}`] = buildPanel('source', s)
  })
  targets.forEach((t) => {
    groupedPlots[`target: ${t}`] = buildPanel('target', t)
  })

  const defaultGroup = (sources[0] ? `source: ${sources[0]}` : (targets[0] ? `target: ${targets[0]}` : ''))
  return {
    groupedPlots,
    defaultGroup,
  }
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  currentProject: null,
  analysisSteps: [],
  isLoading: false,
  loadingStatus: null,
  error: null,
  dataCheck: null,
  explorerData: null,
  isExplorerLoading: false,
  speciesCache: {},
  displayConfigByProject: {},
  sessionOverridesByPlotKey: {},

  fetchProjects: async () => {
    set({ isLoading: true, error: null })
    try {
      const response = await fetch(`${API_BASE}/projects`)
      if (!response.ok) throw new Error('Failed to fetch projects')
      const data = await response.json()
      set({ projects: data.projects, isLoading: false })
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  createProject: async (name: string) => {
    set({ isLoading: true, error: null })
    try {
      const response = await fetch(`${API_BASE}/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      })
      if (!response.ok) throw new Error('Failed to create project')
      const project = await response.json()
      set(state => ({
        projects: [...state.projects, project],
        currentProject: project,
        isLoading: false
      }))
      return project
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
      throw error
    }
  },

  loadProject: async (projectId: string) => {
    set({
      isLoading: true,
      error: null,
      dataCheck: null,
      explorerData: null,
      isExplorerLoading: false,
      activeFilters: { categorical: {}, numerical: {} },
      plotSettings: { embedding: '', colorBy: '' }
    })
    try {
      const response = await fetch(`${API_BASE}/projects/${projectId}`)
      if (!response.ok) throw new Error('Failed to load project')
      const project = await response.json()
      set({ currentProject: project, isLoading: false })
      // Warm species cache once per project (only when data is available).
      if (project?.status && project.status !== 'created') {
        get().getSpeciesMarkers(project.id).catch(() => undefined)
      }
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  deleteProject: async (projectId: string) => {
    set({ isLoading: true, error: null })
    try {
      const response = await fetch(`${API_BASE}/projects/${projectId}`, {
        method: 'DELETE'
      })
      if (!response.ok) throw new Error('Failed to delete project')
      set(state => ({
        projects: state.projects.filter(p => p.id !== projectId),
        currentProject: state.currentProject?.id === projectId ? null : state.currentProject,
        speciesCache: Object.fromEntries(Object.entries(state.speciesCache).filter(([id]) => id !== projectId)),
        isLoading: false
      }))
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false })
    }
  },

  uploadData: async (projectId: string, file: File) => {
    set({ isLoading: true, loadingStatus: 'Uploading data...', error: null })
    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch(`${API_BASE}/projects/${projectId}/upload`, {
        method: 'POST',
        body: formData
      })
      if (!response.ok) throw new Error('Failed to upload data')
      const project = await response.json()
      set(state => ({
        currentProject: project,
        projects: state.projects.map(p => (p.id === project.id ? project : p)),
        loadingStatus: 'Detecting species...'
      }))

      try {
        const speciesInfo = await get().getSpeciesMarkers(project.id)
        const patchedProject = { ...project, species: speciesInfo.species }
        set(state => ({
          currentProject: patchedProject,
          projects: state.projects.map(p => (p.id === project.id ? patchedProject : p))
        }))
      } catch {
        // Keep upload successful even if species detection fails.
      }

      set({ isLoading: false, loadingStatus: null })
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false, loadingStatus: null })
    }
  },

  runAnalysisStep: async (step: string, params: any) => {
    const { currentProject } = get()
    if (!currentProject) return

    const stepLabel = step === 'qc' ? 'QC & Filtering' :
      step === 'metadata' ? 'Metadata Update' :
        step === 'normalize' ? 'Normalization' :
          step === 'pca' ? 'PCA' :
            step === 'neighbors' ? 'KNN Graph' :
              step === 'cluster-filter' ? 'Cluster Filter' :
                step === 'umap' ? 'UMAP/Clustering' :
                  step === 'annotate' ? 'Cell Type Annotation' : step

    set({ isLoading: true, loadingStatus: step === 'qc' ? 'Detecting species...' : `Running ${stepLabel}...`, error: null })
    try {
      if (step === 'qc') {
        const speciesInfo = await get().getSpeciesMarkers(currentProject.id)
        set(state => {
          const nextCurrent = state.currentProject?.id === currentProject.id
            ? { ...state.currentProject, species: speciesInfo.species }
            : state.currentProject
          return {
            currentProject: nextCurrent,
            projects: state.projects.map(p =>
              p.id === currentProject.id ? { ...p, species: speciesInfo.species } : p
            ),
            loadingStatus: `Running ${stepLabel}...`
          }
        })
      }

      const response = await fetch(
        `${API_BASE}/projects/${currentProject.id}/analysis/${step}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params)
        }
      )
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ detail: `Failed to run ${step}` }))
        throw new Error(errorData.detail || `Failed to run ${step}`)
      }
      const project = await response.json()

      // The backend returns the project object directly.
      if (project && project.id) {
        set({ currentProject: project, isLoading: false, loadingStatus: null })
      } else {
        // Fallback: Reload project if response is unexpected
        await get().loadProject(currentProject.id)
        set({ isLoading: false, loadingStatus: null })
      }
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false, loadingStatus: null })
    }
  },

  getPlotData: async (plotType: string, params: any = {}) => {
    const { currentProject, activeFilters } = get()
    if (!currentProject) return null

    try {
      const ignoreFilters = params.ignoreFilters || false
      const requestParams = {
        ...params,
        filters: ignoreFilters ? { categorical: {}, numerical: {} } : activeFilters
      }

      const response = await fetch(
        `${API_BASE}/projects/${currentProject.id}/plot/${plotType}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestParams)
        }
      )
      if (!response.ok) throw new Error(`Failed to get ${plotType} plot`)
      return await response.json()
    } catch (error) {
      set({ error: (error as Error).message })
      return null
    }
  },

  fetchExplorerData: async () => {
    const { currentProject, isExplorerLoading } = get()
    if (!currentProject || isExplorerLoading) return

    set({ isExplorerLoading: true })
    try {
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/explorer-data`)
      if (!response.ok) throw new Error('Failed to fetch explorer data')
      const data = await response.json()
      set({ explorerData: data, isExplorerLoading: false })
    } catch (error) {
      set({ error: (error as Error).message, isExplorerLoading: false })
    }
  },

  checkData: async (projectId: string) => {
    try {
      const response = await fetch(`${API_BASE}/projects/${projectId}/check-data`)
      if (response.ok) {
        const data = await response.json()
        set({ dataCheck: data })
      }
    } catch (error) {
      console.error('Error checking data:', error)
    }
  },

  exportConfig: async () => {
    const { currentProject } = get()
    if (!currentProject) throw new Error('No project selected')

    const response = await fetch(
      `${API_BASE}/projects/${currentProject.id}/export/config`
    )
    if (!response.ok) throw new Error('Failed to export config')
    const data = await response.json()
    return data.config
  },

  importConfig: async (file: File) => {
    set({ isLoading: true, loadingStatus: 'Importing config...', error: null })
    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch(`${API_BASE}/projects/import`, {
        method: 'POST',
        body: formData
      })

      if (!response.ok) throw new Error('Failed to import config')
      const project = await response.json()

      set(state => ({
        projects: [...state.projects, project],
        isLoading: false,
        loadingStatus: null
      }))
      return project
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false, loadingStatus: null })
      throw error
    }
  },

  exportCode: async (format: 'python' | 'notebook', steps?: string[]) => {
    const { currentProject } = get()
    if (!currentProject) throw new Error('No project selected')

    const response = await fetch(
      `${API_BASE}/projects/${currentProject.id}/export/code`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, steps })
      }
    )
    if (!response.ok) throw new Error('Failed to export code')
    const data = await response.json()
    return data.code
  },

  createSubset: async (name: string, filters?: FilterState, preserveState = false) => {
    const { currentProject, activeFilters } = get()
    if (!currentProject) throw new Error('No project selected')

    set({ isLoading: true, loadingStatus: 'Creating subset project...', error: null })
    try {
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/subset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          filters: filters ?? activeFilters,
          preserve_state: Boolean(preserveState),
        })
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ detail: 'Failed to create subset' }))
        throw new Error(errorData.detail)
      }

      const newProject = await response.json()

      // Update project list
      set(state => ({
        projects: [...state.projects, newProject],
        isLoading: false,
        loadingStatus: null
      }))

      return newProject
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false, loadingStatus: null })
      throw error
    }
  },

  mergeProjects: async (projectIds: string[], name: string, batchKey = 'batch', join = 'inner') => {
    set({ isLoading: true, loadingStatus: 'Merging projects...', error: null })
    try {
      const response = await fetch(`${API_BASE}/projects/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          project_ids: projectIds,
          name,
          batch_key: batchKey,
          join
        })
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ detail: 'Failed to merge projects' }))
        throw new Error(errorData.detail)
      }

      const newProject = await response.json()

      // Update project list
      set(state => ({
        projects: [...state.projects, newProject],
        isLoading: false,
        loadingStatus: null
      }))

      return newProject
    } catch (error) {
      set({ error: (error as Error).message, isLoading: false, loadingStatus: null })
      throw error
    }
  },


  // Filtering implementation
  activeFilters: {
    categorical: {},
    numerical: {}
  },

  setFilter: (type: 'categorical' | 'numerical', key: string, value: any) => {
    set(state => {
      const newFilters = { ...state.activeFilters }
      if (type === 'categorical') {
        newFilters.categorical = { ...newFilters.categorical, [key]: value }
        // Remove empty filters
        if (!value || (Array.isArray(value) && value.length === 0)) {
          delete newFilters.categorical[key]
        }
      } else {
        newFilters.numerical = { ...newFilters.numerical, [key]: value }
      }
      return { activeFilters: newFilters }
    })
  },

  clearFilters: () => {
    set({
      activeFilters: {
        categorical: {},
        numerical: {}
      }
    })
  },

  // Plot Settings implementation
  plotSettings: {
    embedding: '',
    colorBy: ''
  },

  setPlotSettings: (settings) => set((state) => ({
    plotSettings: { ...state.plotSettings, ...settings }
  })),

  searchGenes: async (query: string) => {
    const { currentProject } = get()
    if (!currentProject) return []

    try {
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/search-genes?q=${encodeURIComponent(query)}`)
      if (!response.ok) throw new Error('Failed to search genes')
      const data = await response.json()
      return data.genes
    } catch (error) {
      console.error('Error searching genes:', error)
      return []
    }
  },

  previewGeneRegex: async (pattern: string, mode = 'exclude', ignoreCase = true, limit = 20) => {
    const { currentProject } = get()
    if (!currentProject) return { matched_count: 0, kept_count: 0, total_genes: 0, genes: [] }
    try {
      const params = new URLSearchParams({
        pattern,
        mode,
        ignore_case: String(Boolean(ignoreCase)),
        limit: String(limit),
      })
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/genes/regex-preview?${params.toString()}`)
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ detail: 'Failed to preview gene regex' }))
        throw new Error(errorData.detail || 'Failed to preview gene regex')
      }
      const data = await response.json()
      return {
        matched_count: Number(data?.matched_count || 0),
        kept_count: Number(data?.kept_count || 0),
        total_genes: Number(data?.total_genes || 0),
        genes: Array.isArray(data?.genes) ? data.genes.map((g: any) => String(g)) : [],
      }
    } catch (error) {
      console.error('Error previewing gene regex:', error)
      throw error
    }
  },

  getObsValues: async (column: string, limit?: number) => {
    const { currentProject } = get()
    if (!currentProject) return { values: [], annotations: {}, counts: {} }

    try {
      const params = new URLSearchParams()
      if (Number.isFinite(limit) && (limit as number) > 0) params.set('limit', String(limit))
      const suffix = params.toString() ? `?${params.toString()}` : ''
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/obs-values/${column}${suffix}`)
      if (!response.ok) throw new Error('Failed to fetch obs values')
      const data = await response.json()
      return data
    } catch (error) {
      console.error('Error fetching obs values:', error)
      return { values: [], annotations: {}, counts: {} }
    }
  },

  getObsMap: async (sourceColumn: string, targetColumn: string) => {
    const { currentProject } = get()
    if (!currentProject) return { mapping: {} }
    try {
      const params = new URLSearchParams({
        source_column: sourceColumn,
        target_column: targetColumn,
      })
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/obs-map?${params.toString()}`)
      if (!response.ok) throw new Error('Failed to fetch obs map')
      const data = await response.json()
      return { mapping: data?.mapping || {} }
    } catch (error) {
      console.error('Error fetching obs map:', error)
      return { mapping: {} }
    }
  },

  getClusterMarkers: async (nTop = 10) => {
    const { currentProject } = get()
    if (!currentProject) return {}
    try {
      const response = await fetch(`${API_BASE}/projects/${currentProject.id}/markers/cluster?n_top=${nTop}`)
      if (!response.ok) throw new Error('Failed to fetch cluster markers')
      const data = await response.json()
      return data.markers
    } catch (error) {
      console.error('Error fetching cluster markers:', error)
      return {}
    }
  },

  runDifferentialMarkers: async (params) => {
    const { currentProject } = get()
    if (!currentProject) throw new Error('No project selected')
    const response = await fetch(`${API_BASE}/projects/${currentProject.id}/markers/differential`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ detail: 'Failed to run differential markers' }))
      throw new Error(errorData.detail || 'Failed to run differential markers')
    }
    return response.json()
  },

  runFunctionalEnrichment: async (params) => {
    const { currentProject } = get()
    if (!currentProject) throw new Error('No project selected')
    const response = await fetch(`${API_BASE}/projects/${currentProject.id}/markers/enrichment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    })
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ detail: 'Failed to run enrichment analysis' }))
      throw new Error(errorData.detail || 'Failed to run enrichment analysis')
    }
    return response.json()
  },

  runSpatialProximity: async (params) => {
    const { currentProject, activeFilters } = get()
    if (!currentProject) throw new Error('No project selected')
    const response = await fetch(`${API_BASE}/projects/${currentProject.id}/markers/spatial-proximity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...params,
        filters: params?.filters || activeFilters,
      }),
    })
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ detail: 'Failed to run spatial proximity analysis' }))
      throw new Error(errorData.detail || 'Failed to run spatial proximity analysis')
    }
    return response.json()
  },

  getProjectDisplayConfig: async (projectId?: string) => {
    const { currentProject, displayConfigByProject } = get()
    const targetProjectId = projectId || currentProject?.id
    const fallback: ProjectDisplayConfig = { base_palette: { categorical: {}, continuous: {} } }
    if (!targetProjectId) return fallback
    if (displayConfigByProject[targetProjectId]) return displayConfigByProject[targetProjectId]
    try {
      const response = await fetch(`${API_BASE}/projects/${targetProjectId}/display-config`)
      if (!response.ok) throw new Error('Failed to fetch display config')
      const data = await response.json()
      const normalized: ProjectDisplayConfig = {
        base_palette: {
          categorical: data?.base_palette?.categorical || {},
          continuous: data?.base_palette?.continuous || {},
        },
      }
      set((state) => ({
        displayConfigByProject: {
          ...state.displayConfigByProject,
          [targetProjectId]: normalized,
        },
      }))
      return normalized
    } catch {
      return fallback
    }
  },

  saveProjectDisplayConfig: async (config, projectId?: string) => {
    const { currentProject } = get()
    const targetProjectId = projectId || currentProject?.id
    const fallback: ProjectDisplayConfig = { base_palette: { categorical: {}, continuous: {} } }
    if (!targetProjectId) return fallback
    const response = await fetch(`${API_BASE}/projects/${targetProjectId}/display-config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    })
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ detail: 'Failed to save display config' }))
      throw new Error(errorData.detail || 'Failed to save display config')
    }
    const saved = await response.json()
    const normalized: ProjectDisplayConfig = {
      base_palette: {
        categorical: saved?.base_palette?.categorical || {},
        continuous: saved?.base_palette?.continuous || {},
      },
    }
    set((state) => ({
      displayConfigByProject: {
        ...state.displayConfigByProject,
        [targetProjectId]: normalized,
      },
    }))
    return normalized
  },

  setPlotSessionOverride: (plotKey, patch) => {
    if (!plotKey) return
    set((state) => {
      const prev = state.sessionOverridesByPlotKey[plotKey] || {}
      return {
        sessionOverridesByPlotKey: {
          ...state.sessionOverridesByPlotKey,
          [plotKey]: {
            ...prev,
            ...patch,
            categorical_colors: {
              ...(prev.categorical_colors || {}),
              ...(patch.categorical_colors || {}),
            },
            continuous: {
              ...(prev.continuous || {}),
              ...(patch.continuous || {}),
            },
            order: {
              ...(prev.order || {}),
              ...(patch.order || {}),
            },
          },
        },
      }
    })
  },

  resetPlotSessionOverride: (plotKey) => {
    if (!plotKey) return
    set((state) => {
      const next = { ...state.sessionOverridesByPlotKey }
      delete next[plotKey]
      return { sessionOverridesByPlotKey: next }
    })
  },

  resetAllPlotSessionOverrides: () => {
    set({ sessionOverridesByPlotKey: {} })
  },

  runAnalysisAndBuildBundle: async (kind, params) => {
    const topN = Math.max(1, Math.min(200, Number(params?.tableTopN || 20)))
    const projectId = String(get().currentProject?.id || 'project')

    if (kind === 'plot') {
      const plotType = String(params?.plotType || 'barplot')
      const plotParams = params?.plotParams || {}
      const plotKey = makePlotKey(projectId, 'plot', plotType, plotParams)
      const isGeneLoopMode = plotType === 'gene_barplot' && Boolean(plotParams?.loop_mode)
      const plotData = await get().getPlotData(plotType, plotParams)
      if (!plotData) throw new Error('Failed to generate plot')
      const raw = plotData as any
      const rowsAll: Record<string, any>[] = Array.isArray(raw?.table_rows_all) ? raw.table_rows_all : []
      const columns = Array.isArray(raw?.table_columns) && raw.table_columns.length > 0
        ? raw.table_columns
        : (rowsAll[0] ? Object.keys(rowsAll[0]).map(k => ({ key: k, label: k })) : [])
      let viz: AnalysisBundle['viz'] = {
        mode: 'single',
        plot: {
          data: raw?.data || [],
          layout: raw?.layout || {},
        },
      }
      if (isGeneLoopMode) {
        const looped = toGeneBarLoopPlots(
          rowsAll,
          String(plotParams?.groupby || 'group'),
          plotParams?.hue ? String(plotParams.hue) : undefined,
        )
        if (Object.keys(looped.groupedPlots).length > 0) {
          viz = {
            mode: 'grouped',
            groupedPlots: looped.groupedPlots,
            defaultGroup: looped.defaultGroup,
          }
        }
      }
      return {
        kind: 'plot',
        title: `Plot Result: ${plotType}`,
        meta: `Plot type: ${plotType}`,
        viz,
        table: {
          columns,
          rows_top: rowsAll.slice(0, topN),
          rows_all: rowsAll,
          top_n: topN,
          total_rows: rowsAll.length,
        },
        download: {
          filename: buildCsvFilename('plot', [
            plotType,
            plotParams?.groupby ? `groupby-${Array.isArray(plotParams.groupby) ? plotParams.groupby.join('+') : plotParams.groupby}` : '',
            plotParams?.hue ? `hue-${plotParams.hue}` : '',
            plotParams?.genes ? `genes-${String(plotParams.genes).replace(/\s+/g, '')}` : '',
            timestampTag(),
          ]),
          csv_builder_key: 'rows_all',
        },
        style_context: {
          project_id: projectId,
          plot_key: plotKey,
          plot_type: plotType,
          analysis_kind: 'plot',
          categorical_column: typeof plotParams?.hue === 'string'
            ? plotParams.hue
            : (typeof plotParams?.groupby === 'string' ? plotParams.groupby : undefined),
          continuous_feature: typeof plotParams?.genes === 'string' ? plotParams.genes.split(',')[0]?.trim() : undefined,
          shared_across_groups: isGeneLoopMode,
        },
        warnings: [],
      }
    }

    if (kind === 'de') {
      const deParams = { ...(params?.deParams || {}), all_genes: true }
      const deResult = await get().runDifferentialMarkers(deParams)

      const columns = [
        { key: 'group', label: 'group' },
        { key: 'gene', label: 'gene' },
        { key: 'score', label: 'score' },
        { key: 'logfc', label: 'logfc' },
        { key: 'pval_adj', label: 'pval_adj' },
      ]

      let rowsAll: Record<string, any>[] = []
      if (deResult?.mode === 'combined_subset') {
        rowsAll = (deResult?.markers || []).map((m: any) => ({
          group: 'combined',
          gene: m?.gene,
          score: m?.score,
          logfc: m?.logfc,
          pval_adj: m?.pval_adj,
        }))
      } else {
        Object.entries(deResult?.results || {}).forEach(([group, item]: [string, any]) => {
          ; (item?.markers || []).forEach((m: any) => {
            rowsAll.push({
              group,
              gene: m?.gene,
              score: m?.score,
              logfc: m?.logfc,
              pval_adj: m?.pval_adj,
            })
          })
        })
      }
      rowsAll.sort((a, b) => Number(a.pval_adj ?? Infinity) - Number(b.pval_adj ?? Infinity))

      const groupedRows: Record<string, Record<string, any>[]> = {}
      rowsAll.forEach(r => {
        const key = String(r.group || 'combined')
        if (!groupedRows[key]) groupedRows[key] = []
        groupedRows[key].push(r)
      })

      let viz: AnalysisBundle['viz'] = { mode: 'single', plot: toVolcanoPlot(rowsAll, 'DE Volcano Plot') }
      if (Object.keys(groupedRows).length > 1) {
        const groupedPlots: Record<string, { data: any[]; layout: any }> = {}
        Object.entries(groupedRows).forEach(([group, rows]) => {
          groupedPlots[group] = toVolcanoPlot(rows, `DE Volcano Plot (${group})`)
        })
        viz = {
          mode: 'grouped',
          groupedPlots,
          defaultGroup: Object.keys(groupedPlots)[0],
        }
      }

      const subsetCol = deResult?.subset?.column || deParams?.subset_column || 'subset'
      const groupA = deResult?.comparison?.group_a || deParams?.group_a || 'A'
      const groupB = deResult?.comparison?.group_b || deParams?.group_b || 'rest'
      const mode = deParams?.loop_subset_groups ? 'loop' : 'combined'
      const plotKey = makePlotKey(projectId, 'de', 'volcano', deParams)
      return {
        kind: 'de',
        title: 'Differential Expression',
        meta: `A=${subsetCol} | Compare: ${groupA} vs ${groupB}`,
        viz,
        table: {
          columns,
          rows_top: rowsAll.slice(0, topN),
          rows_all: rowsAll,
          top_n: topN,
          total_rows: rowsAll.length,
        },
        download: {
          filename: buildCsvFilename('de', [
            subsetCol,
            deParams?.groupby_column || 'groupby',
            `${groupA}-vs-${groupB}`,
            mode,
            `method-${deParams?.method || 'wilcoxon'}`,
            timestampTag(),
          ]),
          csv_builder_key: 'rows_all',
        },
        style_context: {
          project_id: projectId,
          plot_key: plotKey,
          plot_type: 'volcano',
          analysis_kind: 'de',
          categorical_column: deParams?.groupby_column,
        },
        warnings: Array.isArray(deResult?.warnings) ? deResult.warnings : [],
      }
    }

    if (kind === 'enrichment') {
      const deParams = { ...(params?.deParams || {}), all_genes: true }
      const deResult = await get().runDifferentialMarkers(deParams)
      const topGenes = Math.max(1, Math.min(500, Number(params?.enrichment?.top_genes || 50)))
      const direction = String(params?.enrichment?.gene_direction || 'both').toLowerCase()

      const pickGenes = (markers: any[]) => {
        const filtered = (markers || []).filter((m: any) => {
          const lf = Number(m?.logfc)
          if (!Number.isFinite(lf)) return direction === 'both'
          if (direction === 'up') return lf > 0
          if (direction === 'down') return lf < 0
          return true
        })
        return filtered
          .slice(0, topGenes)
          .map((m: any) => String(m?.gene || '').trim())
          .filter((g: string) => g)
      }

      const buildGenesPayload = () => {
        if (deResult?.mode === 'combined_subset') {
          return { genes: pickGenes(deResult?.markers || []) }
        }
        const genes_by_group: Record<string, string[]> = {}
        Object.entries(deResult?.results || {}).forEach(([group, item]: [string, any]) => {
          const genes = pickGenes(item?.markers || [])
          if (genes.length > 0) genes_by_group[group] = genes
        })
        return { genes_by_group }
      }

      const species = String(get().currentProject?.species || 'human')
      const enrichmentParams = {
        ...buildGenesPayload(),
        gene_sets: resolveEnrichmentGeneSets(String(params?.enrichment?.gene_set || 'auto'), species),
        top_terms: Math.max(1, Math.min(100, Number(params?.enrichment?.top_terms || 15))),
        adjusted_p_cutoff: Math.max(1e-12, Math.min(1, Number(params?.enrichment?.adjusted_p_cutoff ?? 0.05))),
        min_genes: Math.max(2, Math.min(100, Number(params?.enrichment?.min_genes || 5))),
        return_all_terms: true,
      }
      const enrResult = await get().runFunctionalEnrichment(enrichmentParams)

      const columns = [
        { key: 'group', label: 'group' },
        { key: 'term', label: 'term' },
        { key: 'gene_set', label: 'gene_set' },
        { key: 'pval_adj', label: 'pval_adj' },
        { key: 'pval', label: 'pval' },
        { key: 'combined_score', label: 'combined_score' },
        { key: 'odds_ratio', label: 'odds_ratio' },
        { key: 'overlap', label: 'overlap' },
        { key: 'genes', label: 'genes' },
      ]

      let rowsAll: Record<string, any>[] = []
      if (enrResult?.mode === 'single') {
        rowsAll = (enrResult?.terms || []).map((t: any) => ({
          group: 'single',
          term: t?.term,
          gene_set: t?.gene_set,
          pval_adj: t?.pval_adj,
          pval: t?.pval,
          combined_score: t?.combined_score,
          odds_ratio: t?.odds_ratio,
          overlap: t?.overlap,
          genes: Array.isArray(t?.genes) ? t.genes.join(';') : '',
        }))
      } else {
        Object.entries(enrResult?.results || {}).forEach(([group, item]: [string, any]) => {
          ; (item?.terms || []).forEach((t: any) => {
            rowsAll.push({
              group,
              term: t?.term,
              gene_set: t?.gene_set,
              pval_adj: t?.pval_adj,
              pval: t?.pval,
              combined_score: t?.combined_score,
              odds_ratio: t?.odds_ratio,
              overlap: t?.overlap,
              genes: Array.isArray(t?.genes) ? t.genes.join(';') : '',
            })
          })
        })
      }
      rowsAll.sort((a, b) => Number(a.pval_adj ?? Infinity) - Number(b.pval_adj ?? Infinity))

      const groupedRows: Record<string, Record<string, any>[]> = {}
      rowsAll.forEach(r => {
        const key = String(r.group || 'single')
        if (!groupedRows[key]) groupedRows[key] = []
        groupedRows[key].push(r)
      })
      const vizTopTerms = Math.max(1, Math.min(100, Number(params?.enrichment?.top_terms || 15)))
      let viz: AnalysisBundle['viz'] = { mode: 'single', plot: toEnrichmentBarPlot(rowsAll, 'Enrichment Terms', vizTopTerms) }
      if (Object.keys(groupedRows).length > 1) {
        const groupedPlots: Record<string, { data: any[]; layout: any }> = {}
        Object.entries(groupedRows).forEach(([group, rows]) => {
          groupedPlots[group] = toEnrichmentBarPlot(rows, `Enrichment Terms (${group})`, vizTopTerms)
        })
        viz = {
          mode: 'grouped',
          groupedPlots,
          defaultGroup: Object.keys(groupedPlots)[0],
        }
      }

      const plotKey = makePlotKey(projectId, 'enrichment', 'enrichment_bar', {
        deParams,
        enrichment: params?.enrichment || {},
      })
      return {
        kind: 'enrichment',
        title: 'Functional Enrichment',
        meta: `Organism=${enrResult?.settings?.organism || '-'} | Gene sets=${(enrResult?.settings?.gene_sets || []).join(', ')} | Direction=${direction}`,
        viz,
        table: {
          columns,
          rows_top: rowsAll.slice(0, topN),
          rows_all: rowsAll,
          top_n: topN,
          total_rows: rowsAll.length,
        },
        download: {
          filename: buildCsvFilename('enrichment', [
            String(enrResult?.mode || 'single'),
            `set-${params?.enrichment?.gene_set || 'auto'}`,
            `dir-${direction}`,
            `topg-${topGenes}`,
            `topt-${params?.enrichment?.top_terms || 15}`,
            `padj-${params?.enrichment?.adjusted_p_cutoff ?? 0.05}`,
            timestampTag(),
          ]),
          csv_builder_key: 'rows_all',
        },
        style_context: {
          project_id: projectId,
          plot_key: plotKey,
          plot_type: 'enrichment_bar',
          analysis_kind: 'enrichment',
          categorical_column: enrResult?.mode === 'grouped' ? 'group' : undefined,
        },
        warnings: Array.isArray(enrResult?.warnings) ? enrResult.warnings : [],
      }
    }

    if (kind === 'spatial_proximity') {
      const proximityParams = params?.proximityParams || params || {}
      const proxResult = await get().runSpatialProximity(proximityParams)
      const groups = proxResult?.groups || {}
      const groupKeys = Object.keys(groups)
      if (groupKeys.length === 0) {
        throw new Error('No proximity groups returned')
      }

      const rowsAll: Record<string, any>[] = []
      groupKeys.forEach((group) => {
        const item = groups[group] || {}
        const topPairs = Array.isArray(item?.top_pairs) ? item.top_pairs : []
        topPairs.forEach((r: any) => {
          rowsAll.push({
            group,
            mode: r?.mode,
            metric: r?.metric,
            direction: r?.direction,
            source: r?.source,
            target: r?.target,
            count: r?.count,
            value: r?.value,
          })
        })
      })

      rowsAll.sort((a, b) => Number(b?.value ?? -Infinity) - Number(a?.value ?? -Infinity))
      const columns = [
        { key: 'group', label: 'group' },
        { key: 'mode', label: 'mode' },
        { key: 'metric', label: 'metric' },
        { key: 'direction', label: 'direction' },
        { key: 'source', label: 'source' },
        { key: 'target', label: 'target' },
        { key: 'count', label: 'count' },
        { key: 'value', label: 'value' },
      ]
      const splitPlots = toSpatialProximitySplitBarPlots(
        rowsAll,
        String(proxResult?.settings?.groupby_column || 'group'),
        16,
      )
      const plotKey = makePlotKey(projectId, 'spatial_proximity', 'groupby_hue_bar', proximityParams)
      return {
        kind: 'spatial_proximity',
        title: 'Spatial Proximity',
        meta: `Label=${proxResult?.settings?.cell_label_column || '-'} | Group=${proxResult?.settings?.groupby_column || 'all'} | Mode=${proxResult?.settings?.neighbor_mode || 'both'}`,
        viz: {
          mode: 'grouped',
          groupedPlots: splitPlots.groupedPlots,
          defaultGroup: splitPlots.defaultGroup,
        },
        table: {
          columns,
          rows_top: rowsAll.slice(0, topN),
          rows_all: rowsAll,
          top_n: topN,
          total_rows: rowsAll.length,
        },
        download: {
          filename: buildCsvFilename('spatial_proximity', [
            proxResult?.settings?.cell_label_column || 'labels',
            proxResult?.settings?.groupby_column || 'all',
            proxResult?.settings?.neighbor_mode || 'both',
            timestampTag(),
          ]),
          csv_builder_key: 'rows_all',
        },
        style_context: {
          project_id: projectId,
          plot_key: plotKey,
          plot_type: 'groupby_hue_bar',
          analysis_kind: 'spatial_proximity',
          categorical_column: proxResult?.settings?.groupby_column || 'group',
        },
        warnings: Array.isArray(proxResult?.warnings) ? proxResult.warnings : [],
      }
    }

    throw new Error(`Unsupported analysis kind: ${kind}`)
  },

  getSpeciesMarkers: async (projectId?: string) => {
    const { currentProject, speciesCache } = get()
    const targetProjectId = projectId || currentProject?.id
    if (!targetProjectId) return { species: 'unknown', markers: {} }
    const cached = speciesCache[targetProjectId]
    if (cached) {
      set(state => {
        const nextCurrent = state.currentProject?.id === targetProjectId
          ? { ...state.currentProject, species: cached.species }
          : state.currentProject
        return {
          currentProject: nextCurrent,
          projects: state.projects.map(p =>
            p.id === targetProjectId ? { ...p, species: cached.species } : p
          )
        }
      })
      return cached
    }
    try {
      const response = await fetch(`${API_BASE}/projects/${targetProjectId}/markers/species`)
      if (!response.ok) {
        // Project may not have data yet; keep UX quiet and fallback.
        if (response.status === 404) return { species: 'unknown', markers: {} }
        throw new Error('Failed to fetch species markers')
      }
      const data = await response.json()
      set(state => ({
        speciesCache: {
          ...state.speciesCache,
          [targetProjectId]: data
        },
        currentProject: state.currentProject?.id === targetProjectId
          ? { ...state.currentProject, species: data.species }
          : state.currentProject,
        projects: state.projects.map(p =>
          p.id === targetProjectId ? { ...p, species: data.species } : p
        )
      }))
      return data
    } catch (error) {
      console.error('Error fetching species markers:', error)
      return { species: 'unknown', markers: {} }
    }
  },

  getAnnotationContext: async (sourceColumn = 'leiden', nNeighbors = 3, metric = 'euclidean', markerTopN = 30) => {
    const { currentProject } = get()
    if (!currentProject) throw new Error('No project selected')

    const params = new URLSearchParams({
      source_column: sourceColumn,
      n_neighbors: String(nNeighbors),
      metric,
      marker_top_n: String(markerTopN),
    })

    const response = await fetch(`${API_BASE}/projects/${currentProject.id}/annotation/context?${params.toString()}`)
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ detail: 'Failed to fetch annotation context' }))
      throw new Error(errorData.detail || 'Failed to fetch annotation context')
    }

    return await response.json()
  }
}))
