import { useState, useEffect } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import Plot from '../../Plots/UMAPPlot'
import { AnnotationContext } from '../../../types'
import { Toggle } from '../../ui/Toggle'
import { Input } from '../../ui/Input'
import { Button } from '../../ui/Button'
import { Table, TableHead, TableBody, TableRow, TableHeadCell, TableCell } from '../../ui/Table'

const PROMPT_CONTEXT_STORAGE_KEY = 'annotation_prompt_context'

type PromptContext = {
    includeClusterProximity: boolean
    neighbors: number
}
const resolveClusterFilterThreshold = (project: any): number => {
    const clusterFilterHistory = project?.analysis_history?.find((h: any) => h.step === 'cluster-filter')
    if (clusterFilterHistory?.params && Number.isFinite(Number(clusterFilterHistory.params.min_cluster_cells))) {
        return Math.max(0, Number(clusterFilterHistory.params.min_cluster_cells))
    }
    const annotateHistory = project?.analysis_history?.find((h: any) => h.step === 'annotate')
    if (annotateHistory?.params && Number.isFinite(Number(annotateHistory.params.min_cluster_cells))) {
        return Math.max(0, Number(annotateHistory.params.min_cluster_cells))
    }
    const umapHistory = project?.analysis_history?.find((h: any) => h.step === 'umap')
    if (umapHistory?.params && Number.isFinite(Number(umapHistory.params.min_cluster_cells))) {
        return Math.max(0, Number(umapHistory.params.min_cluster_cells))
    }
    return 0
}
const filterClustersByThreshold = (values: string[], counts: Record<string, number>, minCells: number) => {
    const threshold = Math.max(0, Number(minCells || 0))
    if (threshold <= 0) return values
    return values.filter((v) => Number(counts?.[String(v)] || 0) >= threshold)
}
export default function AnnotationStep() {
    const navigate = useNavigate()
    const { currentProject, loadProject, runAnalysisStep, getPlotData, getObsValues, getClusterMarkers, getAnnotationContext, isLoading } = useProjectStore()
    const [umapPlot, setUmapPlot] = useState<any>(null)
    const [clusterSizePlot, setClusterSizePlot] = useState<any>(null)
    const [clusterBarRows, setClusterBarRows] = useState<Array<{ cluster: string; count: number }>>([])
    const [allClusters, setAllClusters] = useState<string[]>([])
    const [clusterAnnotations, setClusterAnnotations] = useState<Record<string, string>>({})
    const [clusters, setClusters] = useState<string[]>([])
    const [clusterMarkers, setClusterMarkers] = useState<Record<string, any>>({})
    const [dotplotData, setDotplotData] = useState<any>(null)
    const [annotationMap, setAnnotationMap] = useState<Record<string, string>>({})
    const [markerJsonTopN, setMarkerJsonTopN] = useState(30)
    const [markerJsonMap, setMarkerJsonMap] = useState<Record<string, string[]>>({})
    const [aiPromptCopied, setAiPromptCopied] = useState(false)
    const [aiPromptCopying, setAiPromptCopying] = useState(false)
    const [aiPromptStatus, setAiPromptStatus] = useState<string | null>(null)
    const [aiPromptStatusIsError, setAiPromptStatusIsError] = useState(false)
    const [promptContext, setPromptContext] = useState<PromptContext>({
        includeClusterProximity: true,
        neighbors: 3,
    })
    const [annotationContext, setAnnotationContext] = useState<AnnotationContext | null>(null)
    const [labelImportText, setLabelImportText] = useState('')
    const [labelImportMessage, setLabelImportMessage] = useState<string | null>(null)
    const [labelImportError, setLabelImportError] = useState<string | null>(null)
    const [loadingMarkerJson, setLoadingMarkerJson] = useState(false)
    const [loadingInitial, setLoadingInitial] = useState(false)
    const [loadingDotplot, setLoadingDotplot] = useState(false)
    const [loadingClusterMarkers, setLoadingClusterMarkers] = useState(false)
    const [labelsPanelMode, setLabelsPanelMode] = useState<'labels' | 'json'>('labels')
    const [dotplotRequested, setDotplotRequested] = useState(false)
    const [isFinished, setIsFinished] = useState(false)
    const [minClusterCells, setMinClusterCells] = useState(0)
    const [appliedMinClusterCells, setAppliedMinClusterCells] = useState(0)
    const [clusterCounts, setClusterCounts] = useState<Record<string, number>>({})
    const [applyingClusterFilter, setApplyingClusterFilter] = useState(false)
    const buildClusterSizePlot = (rows: Array<{ cluster: string; count: number }>, threshold: number) => ({
        data: [{
            type: 'bar',
            x: rows.map((r) => r.cluster),
            y: rows.map((r) => r.count),
            marker: {
                color: rows.map((r) =>
                    Number(r.count || 0) >= Math.max(0, Number(threshold || 0)) ? '#3b82f6' : '#cbd5e1'
                ),
            },
            hovertemplate: 'Cluster=%{x}<br>Cells=%{y}<extra></extra>',
        }],
        layout: {
            title: 'Cells per Leiden Cluster',
            xaxis: { title: 'leiden', automargin: true },
            yaxis: { title: 'Cell count', automargin: true },
            autosize: true,
            margin: { l: 60, r: 20, t: 50, b: 80 },
        },
    })
    const applyClusterVisibility = (
        threshold: number,
        sourceClusters: string[] = allClusters,
        countsMap: Record<string, number> = clusterCounts,
        annotationDefaults: Record<string, string> = clusterAnnotations,
    ) => {
        const filteredClusters = filterClustersByThreshold(sourceClusters, countsMap, threshold)
        setClusters(filteredClusters)
        setAnnotationMap((prev) => {
            const next: Record<string, string> = {}
            sourceClusters.forEach((c) => {
                if (filteredClusters.includes(c)) {
                    next[c] = prev[c] ?? annotationDefaults[c] ?? c
                } else {
                    // Hidden clusters are explicitly cleared after applying cluster filter.
                    next[c] = ''
                }
            })
            return next
        })
    }
    useEffect(() => {
        if (!currentProject?.id) return
        setUmapPlot(null)
        setClusterSizePlot(null)
        setClusterBarRows([])
        setAllClusters([])
        setClusterAnnotations({})
        setClusters([])
        setClusterMarkers({})
        setDotplotData(null)
        setAnnotationMap({})
        setMarkerJsonMap({})
        setAnnotationContext(null)
        setLabelsPanelMode('labels')
        setDotplotRequested(false)
        setIsFinished(false)
        const initialThreshold = resolveClusterFilterThreshold(currentProject)
        setMinClusterCells(initialThreshold)
        setAppliedMinClusterCells(initialThreshold)
        setClusterCounts({})
        setLoadingClusterMarkers(false)
        loadInitialData(initialThreshold)
    }, [currentProject?.id])
    useEffect(() => {
        if (!currentProject?.id) return
        const nextAppliedThreshold = resolveClusterFilterThreshold(currentProject)
        setMinClusterCells(nextAppliedThreshold)
        setAppliedMinClusterCells((prev) => {
            if (prev !== nextAppliedThreshold) {
                if (allClusters.length > 0) {
                    applyClusterVisibility(nextAppliedThreshold)
                }
                if (clusterBarRows.length > 0) {
                    setClusterSizePlot(buildClusterSizePlot(clusterBarRows, nextAppliedThreshold))
                }
                return nextAppliedThreshold
            }
            return prev
        })
    }, [currentProject?.id, currentProject?.analysis_history, allClusters, clusterCounts, clusterAnnotations, clusterBarRows])
    useEffect(() => {
        const loadAnnotationDefaults = async () => {
            let storedPromptContext: Partial<PromptContext> = {}
            try {
                try {
                    const raw = localStorage.getItem(PROMPT_CONTEXT_STORAGE_KEY)
                    if (raw) {
                        const parsed = JSON.parse(raw)
                        if (typeof parsed?.includeClusterProximity === 'boolean') {
                            storedPromptContext.includeClusterProximity = parsed.includeClusterProximity
                        }
                        if (Number.isFinite(parsed?.neighbors)) {
                            storedPromptContext.neighbors = Math.max(1, Math.min(20, Number(parsed.neighbors)))
                        }
                    }
                } catch {
                    // Ignore malformed local preference payloads.
                }
                let settingsNeighbors = 3
                const response = await fetch('/api/settings')
                if (response.ok) {
                    const settings = await response.json()
                    if (Number.isFinite(settings?.annotation_marker_top_n_default)) {
                        setMarkerJsonTopN(Math.max(1, Number(settings.annotation_marker_top_n_default)))
                    }
                    if (Number.isFinite(settings?.annotation_neighbors_default)) {
                        settingsNeighbors = Math.max(1, Math.min(20, Number(settings.annotation_neighbors_default)))
                    }
                }
                setPromptContext((prev) => ({
                    includeClusterProximity:
                        typeof storedPromptContext.includeClusterProximity === 'boolean'
                            ? storedPromptContext.includeClusterProximity
                            : prev.includeClusterProximity,
                    neighbors: storedPromptContext.neighbors ?? settingsNeighbors,
                }))
            } catch {
                // Keep local defaults when global settings are unavailable.
                if (typeof storedPromptContext.includeClusterProximity === 'boolean' || Number.isFinite(storedPromptContext.neighbors)) {
                    setPromptContext((prev) => ({
                        includeClusterProximity:
                            typeof storedPromptContext.includeClusterProximity === 'boolean'
                                ? storedPromptContext.includeClusterProximity
                                : prev.includeClusterProximity,
                        neighbors: storedPromptContext.neighbors ?? prev.neighbors,
                    }))
                }
            }
        }
        loadAnnotationDefaults()
    }, [currentProject?.id])
    useEffect(() => {
        try {
            localStorage.setItem(PROMPT_CONTEXT_STORAGE_KEY, JSON.stringify(promptContext))
        } catch {
            // Ignore local persistence failures.
        }
    }, [promptContext])
    const loadInitialData = async (threshold: number = appliedMinClusterCells) => {
        setLoadingInitial(true)
        try {
            // 1. Load UMAP plot (colored by leiden)
            const umap = await getPlotData('umap', { color_by: 'leiden', ignoreFilters: true })
            if (umap) setUmapPlot(umap)
        } finally {
            setLoadingInitial(false)
        }
        try {
            // 2. Load clusters, labels and cluster-size bar asynchronously after UMAP is visible
            const { values, annotations, counts } = await getObsValues('leiden')
            const countsByCluster = Object.fromEntries(
                Object.entries(counts || {}).map(([k, v]) => [String(k), Number(v || 0)])
            )
            setClusterCounts(countsByCluster)
            const all = values.map((v) => String(v))
            const annotationDefaults: Record<string, string> = {}
            all.forEach((v) => {
                annotationDefaults[v] = annotations?.[v] || v
            })
            setAllClusters(all)
            setClusterAnnotations(annotationDefaults)
            applyClusterVisibility(threshold, all, countsByCluster, annotationDefaults)
            const clusterBar = await getPlotData('barplot', { groupby: 'leiden', ignoreFilters: true })
            if (clusterBar?.table_rows_all) {
                const rows = (clusterBar.table_rows_all || [])
                    .map((r: any) => ({
                        cluster: String(r?.group ?? ''),
                        count: Number(r?.count ?? 0),
                    }))
                    .filter((r: any) => r.cluster !== '')
                    .sort((a: any, b: any) => {
                        const na = Number(a.cluster)
                        const nb = Number(b.cluster)
                        const aNum = Number.isFinite(na)
                        const bNum = Number.isFinite(nb)
                        if (aNum && bNum) return na - nb
                        if (aNum) return -1
                        if (bNum) return 1
                        return a.cluster.localeCompare(b.cluster)
                    })
                setClusterBarRows(rows)
                setClusterSizePlot(buildClusterSizePlot(rows, threshold))
            } else {
                setClusterBarRows([])
                setClusterSizePlot(null)
            }
            // 3. Load marker genes asynchronously after UMAP/basic info are shown
            setLoadingClusterMarkers(true)
            try {
                const markers = await getClusterMarkers(15)
                setClusterMarkers(markers)
            } finally {
                setLoadingClusterMarkers(false)
            }
        } catch (e) {
            console.error('Error loading annotation details:', e)
            setLoadingClusterMarkers(false)
        }
    }
    const loadMarkerJson = async (nTop: number) => {
        setLoadingMarkerJson(true)
        try {
            const markers = await getClusterMarkers(nTop)
            const formatted: Record<string, string[]> = {}
            Object.entries(markers || {}).forEach(([cluster, markerList]: [string, any]) => {
                formatted[cluster] = (markerList || [])
                    .map((m: any) => m?.gene)
                    .filter((g: any) => typeof g === 'string')
            })
            setMarkerJsonMap(formatted)
        } finally {
            setLoadingMarkerJson(false)
        }
    }
    useEffect(() => {
        if (!currentProject?.id) return
        if (!Number.isFinite(markerJsonTopN) || markerJsonTopN < 1) return
        loadMarkerJson(markerJsonTopN)
    }, [markerJsonTopN, currentProject?.id])
    const loadDotplot = async (genes: string[], groups?: string[]) => {
        if (genes.length === 0) return
        setLoadingDotplot(true)
        try {
            const data = await getPlotData('dotplot', {
                genes: genes.join(','),
                gene_groups: groups?.join(','),
                groupby: 'leiden'
            })
            if (data) setDotplotData(data)
        } finally {
            setLoadingDotplot(false)
        }
    }
    const reloadClusterDotplot = () => {
        const visibleClusterSet = new Set(clusters.map(String))
        let genes: string[] = []
        let groups: string[] = []
        Object.entries(clusterMarkers).forEach(([cluster, markers]: [string, any]) => {
            if (!visibleClusterSet.has(String(cluster))) return
            markers.slice(0, 3).forEach((m: any) => {
                genes.push(m.gene)
                groups.push(`Cluster ${cluster} `)
            })
        })
        loadDotplot(genes.slice(0, 50), groups.slice(0, 50))
        setDotplotRequested(true)
    }
    const handleRun = async () => {
        const submitMap: Record<string, string> = {}
        allClusters.forEach((c) => {
            submitMap[c] = String(annotationMap[c] ?? '')
        })
        await runAnalysisStep('annotate', {
            annotation_map: submitMap,
            source_column: 'leiden'
        })
        setIsFinished(true)
    }
    const handleApplyClusterFilter = async () => {
        const threshold = Math.max(0, Number(minClusterCells || 0))
        try {
            setApplyingClusterFilter(true)
            if (!currentProject?.id) throw new Error('No project selected')
            const response = await fetch(`/api/projects/${currentProject.id}/analysis/cluster-filter`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    source_column: 'leiden',
                    min_cluster_cells: threshold,
                }),
            })
            if (!response.ok) {
                const errorData = await response.json().catch(() => ({ detail: 'Failed to apply cluster filter' }))
                throw new Error(errorData.detail || 'Failed to apply cluster filter')
            }
            await loadProject(currentProject.id)
            setAppliedMinClusterCells(threshold)
            applyClusterVisibility(threshold)
            setDotplotData(null)
            setDotplotRequested(false)
            if (clusterBarRows.length > 0) {
                setClusterSizePlot(buildClusterSizePlot(clusterBarRows, threshold))
            }
        } catch (e) {
            setLabelImportError((e as Error)?.message || 'Failed to apply cluster filter')
        } finally {
            setApplyingClusterFilter(false)
        }
    }
    const handleFinish = async () => {
        navigate(`/ explorer / ${currentProject?.id} `)
    }
    const handleLabelChange = (cluster: string, label: string) => {
        setAnnotationMap(prev => ({
            ...prev,
            [cluster]: label
        }))
    }
    const handleCopyAiPrompt = async () => {
        if (aiPromptCopying) return
        setAiPromptCopying(true)
        setAiPromptCopied(false)
        setAiPromptStatus(null)
        setAiPromptStatusIsError(false)
        const visibleSet = new Set(clusters.map(String))
        const visibleMarkerJson = Object.fromEntries(
            Object.entries(markerJsonMap || {}).filter(([k]) => visibleSet.has(String(k)))
        )
        const jsonText = JSON.stringify(visibleMarkerJson, null, 2)
        let prompt = `I have a single-cell RNA-seq dataset. Please assign the most likely cell type for each cluster by jointly considering: 1) marker genes per cluster 2) relative proximity between clusters in UMAP space (nearby clusters are more likely to be related lineages/states). 3) uncertainty handling: if evidence is insufficient or conflicting, do NOT force an assignment; use "Unknown" (or "Uncertain") for that cluster.
Return ONLY a JSON object: { "0": "T cell", "1": "B cell", "2": "Unknown" }
Marker genes(top ${markerJsonTopN}): ${jsonText} `
        if (promptContext.includeClusterProximity && currentProject?.id) {
            try {
                const context = await getAnnotationContext('leiden', promptContext.neighbors, 'euclidean', markerJsonTopN)
                const filteredClusters = context.clusters.filter((c) => visibleSet.has(String(c)))
                const filteredNearest = Object.fromEntries(
                    Object.entries(context.nearest_neighbors || {})
                        .filter(([cluster]) => visibleSet.has(String(cluster)))
                        .map(([cluster, neighbors]) => [
                            cluster,
                            (neighbors || []).filter((n: any) => visibleSet.has(String(n?.cluster))),
                        ])
                )
                const filteredContext: AnnotationContext = {
                    ...context,
                    clusters: filteredClusters,
                    nearest_neighbors: filteredNearest,
                    centroids: Object.fromEntries(
                        Object.entries(context.centroids || {}).filter(([cluster]) => visibleSet.has(String(cluster)))
                    ),
                    distance_matrix: Object.fromEntries(
                        Object.entries(context.distance_matrix || {})
                            .filter(([cluster]) => visibleSet.has(String(cluster)))
                            .map(([cluster, row]) => [
                                cluster,
                                Object.fromEntries(
                                    Object.entries(row || {}).filter(([target]) => visibleSet.has(String(target)))
                                ),
                            ])
                    ),
                    markers: Object.fromEntries(
                        Object.entries(context.markers || {}).filter(([cluster]) => visibleSet.has(String(cluster)))
                    ),
                }
                setAnnotationContext(filteredContext)
                const neighborJson = JSON.stringify(filteredNearest, null, 2)
                prompt += `\n\nCluster proximity context(UMAP centroid nearest neighbors): \n${neighborJson} `
            } catch (e) {
                setAiPromptStatus(`Distance context unavailable, copied marker-only prompt. (${(e as Error).message})`)
                setAiPromptStatusIsError(false)
            }
        } else {
            setAnnotationContext(null)
        }
        try {
            const ta = document.createElement('textarea')
            ta.value = prompt
            document.body.appendChild(ta)
            ta.select()
            document.execCommand('copy')
            document.body.removeChild(ta)
            setAiPromptCopied(true)
            setLabelsPanelMode('json')
            setTimeout(() => setAiPromptCopied(false), 2000)
        } catch {
            setAiPromptStatus('Failed to copy prompt to clipboard')
            setAiPromptStatusIsError(true)
        } finally {
            setAiPromptCopying(false)
        }
    }
    const handleImportLabelsFromJson = () => {
        setLabelImportError(null)
        setLabelImportMessage(null)
        if (!labelImportText.trim()) {
            setLabelImportError('Please paste a JSON object first')
            return
        }
        let parsed: any
        try {
            parsed = JSON.parse(labelImportText)
        } catch {
            setLabelImportError('Invalid JSON format')
            return
        }
        let updates: Record<string, string> = {}
        if (Array.isArray(parsed)) {
            // Optional format: [{ cluster:"0", label:"T cell" }, ...]
            parsed.forEach((item: any) => {
                if (item && item.cluster !== undefined && item.label !== undefined) {
                    updates[String(item.cluster)] = String(item.label)
                }
            })
        } else if (parsed && typeof parsed === 'object') {
            // Primary format: {"0":"T cell","1":"B cell" }
            Object.entries(parsed).forEach(([k, v]) => {
                updates[String(k)] = String(v)
            })
        } else {
            setLabelImportError('Unsupported JSON shape')
            return
        }
        const clusterSet = new Set(clusters.map(String))
        const filteredUpdates: Record<string, string> = {}
        Object.entries(updates).forEach(([cluster, label]) => {
            if (clusterSet.has(cluster)) filteredUpdates[cluster] = label
        })
        const matched = Object.keys(filteredUpdates).length
        if (matched === 0) {
            setLabelImportError('No matching cluster IDs found in JSON')
            return
        }
        setAnnotationMap(prev => ({ ...prev, ...filteredUpdates }))
        setLabelImportMessage(`Imported labels for ${matched} cluster(s)`)
        setLabelsPanelMode('labels')
    }
    const visibleClusterSet = new Set(clusters.map(String))
    const markerEntries = Object.entries(markerJsonMap)
        .filter(([k]) => visibleClusterSet.has(String(k)))
        .sort(([a], [b]) => {
            const na = Number(a)
            const nb = Number(b)
            const aNum = Number.isFinite(na)
            const bNum = Number.isFinite(nb)
            if (aNum && bNum) return na - nb
            if (aNum) return -1
            if (bNum) return 1
            return a.localeCompare(b)
        })
    return (
        <div className="ui-fade-in">
            {applyingClusterFilter ? (
                <div className="ui-card u-p-4-center">
                    <span className="spinner u-mb-4"></span>
                    <p className="u-m-0">Applying cluster display filter...</p>
                </div>
            ) : isFinished ? (
                <div className="ui-card u-p-3-center">
                    <div className="u-text-3xl u-mb-6">🎉</div>
                    <h3 className="u-text-success u-mt-0">Labels Applied Successfully!</h3>
                    <p className="u-text-body u-text-muted u-mb-8">
                        Your cells have been annotated. You can now explore the data or re-annotate if needed.
                    </p>
                    <div className="u-flex u-gap-4 u-justify-center">
                        <Button onClick={handleFinish}>Open Explorer</Button>
                        <Button variant="secondary" onClick={() => setIsFinished(false)}>Re-edit Labels</Button>
                    </div>
                </div>
            ) : (
                <>
                    {loadingInitial ? (
                        <div className="ui-card u-p-4-center">
                            <span className="spinner u-mb-4"></span>
                            <p>Loading basic annotation view...</p>
                        </div>
                    ) : (
                        <div>
                            <div className="ui-split-grid-2">
                                <div className="ui-card u-flex-col u-m-0" style={{ height: '500px' }}>
                                    <h4 className="ui-eyebrow u-mt-0 u-mb-4">
                                        Cluster Filter
                                    </h4>
                                    <div className="plot-container-mini u-mb-4">
                                        {clusterSizePlot ? (
                                            <Plot data={clusterSizePlot.data} layout={clusterSizePlot.layout} useResizeHandler={true} className="u-full-size" />
                                        ) : (
                                            <div className="spinner-container">Loading cluster counts...</div>
                                        )}
                                    </div>
                                    <div>
                                        <div className="u-flex u-gap-2 u-items-end">
                                            <Input
                                                label="Min cells per cluster (k)"
                                                type="number"
                                                min="0"
                                                value={minClusterCells}
                                                onChange={(e) => setMinClusterCells(Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0))}
                                                containerClassName="u-mb-0 u-flex-1"
                                            />
                                            <Button
                                                variant="secondary"
                                                onClick={handleApplyClusterFilter}
                                                disabled={isLoading || loadingInitial || Number(minClusterCells) === Number(appliedMinClusterCells)}
                                                isLoading={applyingClusterFilter}
                                            >
                                                Apply Cluster Filter
                                            </Button>
                                        </div>
                                        <div className="u-mt-2 u-text-caption">
                                            Showing {clusters.length}/{Object.keys(clusterCounts).length} clusters (k = {appliedMinClusterCells}).
                                        </div>
                                    </div>
                                </div>
                                <div className="ui-card u-flex-col u-m-0" style={{ height: '500px' }}>
                                    <h4 className="ui-eyebrow u-mt-0 u-mb-6">
                                        Cluster Visualization
                                    </h4>
                                    <div className="plot-container-mini u-flex-1">
                                        {umapPlot ? (
                                            <Plot data={umapPlot.data} layout={umapPlot.layout} useResizeHandler={true} className="u-full-size" />
                                        ) : (
                                            <div className="spinner-container">Loading UMAP...</div>
                                        )}
                                    </div>
                                </div>
                                <div className="ui-card u-flex-col u-m-0" style={{ height: '500px' }}>
                                    <h4 className="ui-eyebrow u-mt-0 u-mb-6">
                                        Marker Genes JSON
                                    </h4>
                                    <div className="u-flex-1 u-min-h-0 u-flex-col">
                                        <div className="u-control-stack u-mb-4">
                                            <div className="u-flex u-flex-wrap u-items-end u-gap-2">
                                                <div className="ui-inline-control">
                                                    <Input
                                                        label={<span className="u-text-caption">Top N</span>}
                                                        type="number"
                                                        min={1}
                                                        max={200}
                                                        value={markerJsonTopN}
                                                        onChange={(e) => {
                                                            const n = Number.parseInt(e.target.value || '30', 10)
                                                            setMarkerJsonTopN(Number.isFinite(n) && n > 0 ? n : 30)
                                                        }}
                                                        containerClassName="u-mb-0"
                                                    />
                                                </div>
                                                <div className="ui-inline-control">
                                                    <Input
                                                        label={<span className="u-text-caption">Neighbors</span>}
                                                        type="number"
                                                        min={1}
                                                        max={20}
                                                        value={promptContext.neighbors}
                                                        onChange={(e) => {
                                                            const n = Number.parseInt(e.target.value || '3', 10)
                                                            const next = Number.isFinite(n) && n > 0 ? Math.min(n, 20) : 3
                                                            setPromptContext((prev) => ({ ...prev, neighbors: next }))
                                                        }}
                                                        disabled={!promptContext.includeClusterProximity}
                                                        containerClassName="u-mb-0"
                                                    />
                                                </div>
                                                <div className="ui-inline-control">
                                                    <Toggle
                                                        checked={promptContext.includeClusterProximity}
                                                        onChange={(e) => setPromptContext((prev) => ({ ...prev, includeClusterProximity: e.target.checked }))}
                                                        falseLabel="Off"
                                                        trueLabel="Use proximity"
                                                    />
                                                </div>
                                            </div>
                                            <div className="u-control-row">
                                                <div className="ui-action-inline-wrap u-shrink-0">
                                                    <Button
                                                        variant="secondary"
                                                        className="ui-btn--info-soft"
                                                        onClick={handleCopyAiPrompt}
                                                        disabled={aiPromptCopying}
                                                    >
                                                        {aiPromptCopying ? 'Generating...' : aiPromptCopied ? 'Copied' : 'Copy AI Prompt ✨'}
                                                    </Button>
                                                </div>
                                            </div>
                                            {aiPromptStatus && (
                                                <div className={aiPromptStatusIsError ? 'u-text-caption u-text-danger' : 'u-text-caption'}>
                                                    {aiPromptStatus}
                                                </div>
                                            )}
                                        </div>
                                        <div className="u-mb-3 u-text-caption">
                                            {promptContext.includeClusterProximity
                                                ? 'Prompt includes marker genes + UMAP cluster proximity.'
                                                : 'Prompt generated with marker genes only.'}
                                            {annotationContext && promptContext.includeClusterProximity && (
                                                <span> (clusters: {annotationContext.clusters.length}, neighbors: {promptContext.neighbors})</span>
                                            )}
                                        </div>
                                        <div className="ui-card--base u-p-3 u-flex-1 u-min-h-0 u-overflow-y-auto">
                                            {loadingMarkerJson ? (
                                                <div className="u-text-body-sm u-text-muted u-p-2">
                                                    Loading marker genes...
                                                </div>
                                            ) : markerEntries.length === 0 ? (
                                                <div className="u-text-body-sm u-text-muted u-p-2">
                                                    No marker genes available
                                                </div>
                                            ) : (
                                                <div className="u-flex-col u-gap-2">
                                                    {markerEntries.map(([cluster, genes]) => (
                                                        <div key={cluster} className="ui-card--white u-p-2">
                                                            <div className="u-mb-2">
                                                                <span className="ui-tag ui-tag--status ui-tag--info">
                                                                    Cluster {cluster}
                                                                </span>
                                                            </div>
                                                            <div className="ui-tag-list">
                                                                {(genes || []).map((gene) => (
                                                                    <span
                                                                        key={`${cluster}-${gene}`}
                                                                        className="ui-tag ui-tag--soft"
                                                                    >
                                                                        {gene}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                                <div className="ui-card u-flex-col u-m-0" style={{ height: '500px' }}>
                                    <div className="u-flex-between-center u-mb-3">
                                        <h4 className="ui-eyebrow u-m-0">
                                            Labels & JSON Import
                                        </h4>
                                        <Toggle
                                            checked={labelsPanelMode === 'json'}
                                            onChange={(e) => setLabelsPanelMode(e.target.checked ? 'json' : 'labels')}
                                            falseLabel="Labels"
                                            trueLabel="JSON"
                                        />
                                    </div>
                                    {labelsPanelMode === 'labels' ? (
                                        <div className="u-flex-1 u-overflow-y-auto">
                                            <Table className="ui-label-map-table">
                                                <TableHead className="ui-sticky-thead">
                                                    <TableRow>
                                                        <TableHeadCell className="u-text-left">Cluster</TableHeadCell>
                                                        <TableHeadCell className="u-text-left">Label</TableHeadCell>
                                                    </TableRow>
                                                </TableHead>
                                                <TableBody>
                                                    {clusters.map(cluster => (
                                                        <TableRow key={cluster}>
                                                            <TableCell className="u-v-middle">
                                                                <span className="ui-tag ui-tag--status ui-tag--info">
                                                                    {cluster}
                                                                </span>
                                                            </TableCell>
                                                            <TableCell>
                                                                <Input
                                                                    type="text"
                                                                    value={annotationMap[cluster] || ''}
                                                                    onChange={(e) => handleLabelChange(cluster, e.target.value)}
                                                                    placeholder={`Assign label...`}
                                                                    className="u-p-2"
                                                                    containerClassName="u-m-0"
                                                                />
                                                            </TableCell>
                                                        </TableRow>
                                                    ))}
                                                </TableBody>
                                            </Table>
                                        </div>
                                    ) : (
                                        <div className="u-flex-col u-flex-1">
                                            <p className="u-text-body-sm u-text-muted u-mt-0">
                                                Format: <code>{'{"0":"T cell","1":"B cell" }'}</code>
                                            </p>
                                            <textarea
                                                value={labelImportText}
                                                onChange={(e) => setLabelImportText(e.target.value)}
                                                placeholder='Paste JSON here...'
                                                rows={6}
                                                className="ui-json-textarea"
                                            />
                                            <div className="u-flex u-gap-3 u-items-center u-flex-wrap">
                                                <Button variant="secondary" onClick={handleImportLabelsFromJson}>
                                                    Apply JSON Labels
                                                </Button>
                                                {labelImportMessage && (
                                                    <span className="u-text-body-sm u-text-success">{labelImportMessage}</span>
                                                )}
                                                {labelImportError && (
                                                    <span className="u-text-body-sm u-text-danger">{labelImportError}</span>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="ui-card u-mt-4">
                                <div className="ui-card__header-row">
                                    <h4 className="ui-eyebrow u-m-0">
                                        Verify with Marker Genes
                                    </h4>
                                    <Button
                                        variant="secondary"
                                        size="sm"
                                        onClick={reloadClusterDotplot}
                                        disabled={loadingClusterMarkers}
                                        isLoading={loadingDotplot}
                                    >
                                        Generate Dotplot
                                    </Button>
                                </div>
                                <div className="plot-container-mini">
                                    {loadingClusterMarkers ? (
                                        <div className="spinner-container">Computing marker genes...</div>
                                    ) : !dotplotRequested ? (
                                        <div className="spinner-container">Dotplot not generated yet. Click"Generate Dotplot".</div>
                                    ) : loadingDotplot ? (
                                        <div className="spinner-container">Generating dotplot...</div>
                                    ) : dotplotData ? (
                                        <div className="ui-plot-scroll-wrap" style={{ height: dotplotData.layout?.height ? `${dotplotData.layout.height} px` : '400px' }}>
                                            <Plot
                                                data={dotplotData.data}
                                                layout={dotplotData.layout}
                                                config={{
                                                    responsive: true,
                                                    displayModeBar: true,
                                                    displaylogo: false
                                                }}
                                                useResizeHandler={true}
                                                style={{ width: "100%", height: "100%" }}
                                            />
                                        </div>
                                    ) : (
                                        <div className="spinner-container">No marker data available</div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                    <div className="u-mt-10 u-flex u-gap-4">
                        <Button onClick={handleRun} disabled={isLoading || loadingInitial} className="u-flex-1" isLoading={isLoading}>
                            Apply Cell Type Labels
                        </Button>
                        <Button variant="secondary" className="u-flex-1" onClick={() => navigate(`/explorer/${currentProject?.id}`)}>
                            Skip & Open Explorer
                        </Button>
                    </div>
                </>
            )}
        </div>
    )
}
