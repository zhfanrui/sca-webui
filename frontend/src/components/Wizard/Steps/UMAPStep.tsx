import { useState, useEffect, useRef } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import Plot from '../../Plots/UMAPPlot'
import { Toggle } from '../../ui/Toggle'
import { Input } from '../../ui/Input'
import { Button } from '../../ui/Button'
export default function UMAPStep({ onNext }: { onNext: () => void }) {
    const navigate = useNavigate()
    const { currentProject, runAnalysisStep, getPlotData, isLoading } = useProjectStore()
    const [umapPlot, setUmapPlot] = useState<any>(null)
    const [isEditing, setIsEditing] = useState(false)
    const [params, setParams] = useState({
        resolution: 1.0,
        min_dist: 0.5,
        n_threads: 8,
        refine_with_igraph: false,
    })
    const didLoadPlots = useRef(false)
    useEffect(() => {
        didLoadPlots.current = false
        setUmapPlot(null)
    }, [currentProject?.id])
    useEffect(() => {
        const umapHistory = currentProject?.analysis_history?.find((h: any) => h.step === 'umap')
        if (umapHistory?.params) {
            setParams(prev => ({
                ...prev,
                resolution: Number.isFinite(Number(umapHistory.params.resolution))
                    ? Number(umapHistory.params.resolution)
                    : prev.resolution,
                min_dist: Number.isFinite(Number(umapHistory.params.min_dist))
                    ? Number(umapHistory.params.min_dist)
                    : prev.min_dist,
                n_threads: Number.isFinite(Number(umapHistory.params.n_threads))
                    ? Math.max(1, Math.trunc(Number(umapHistory.params.n_threads)))
                    : prev.n_threads,
                refine_with_igraph: typeof umapHistory.params.refine_with_igraph === 'boolean'
                    ? umapHistory.params.refine_with_igraph
                    : prev.refine_with_igraph,
            }))
        }
    }, [currentProject?.id, currentProject?.analysis_history])
    useEffect(() => {
        if ((currentProject?.status === 'completed' || currentProject?.status === 'umap') && currentProject?.id) {
            if (didLoadPlots.current) return
            didLoadPlots.current = true
            loadPlots()
        }
        if (currentProject?.status === 'neighbors') {
            setIsEditing(true)
        } else if (currentProject?.status === 'completed' || currentProject?.status === 'umap') {
            setIsEditing(false)
        }
    }, [currentProject?.id, currentProject?.status])
    const loadPlots = async () => {
        try {
            const umap = await getPlotData('umap', { color_by: 'leiden', ignoreFilters: true })
            if (umap) setUmapPlot(umap)
        } catch (e) {
            console.error('Error loading UMAP plot:', e)
        }
    }
    const handleRun = async () => {
        await runAnalysisStep('umap', params)
        setIsEditing(false)
    }
    const showResults = (currentProject?.status === 'completed' || currentProject?.status === 'umap') && !isEditing
    if (showResults) {
        return (
            <div className="ui-fade-in">
                <div className="ui-card">
                    <div className="ui-card__header-row">
                        <h4 className="u-success-title">
                            <span className="u-checkmark">✓</span> UMAP & Clustering Complete
                        </h4>
                        <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>
                            Edit Parameters
                        </Button>
                    </div>
                    <div className="plot-container-mini" style={{ minHeight: '500px', marginBottom: '1.5rem' }}>
                        {umapPlot ? <Plot data={umapPlot.data} layout={umapPlot.layout} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading plot...</div>}
                    </div>
                    <div className="u-flex-gap-4">
                        <Button onClick={onNext} className="u-flex-1">
                            Next Step: Cell Type Annotation
                        </Button>
                        <Button variant="secondary" onClick={() => navigate(`/explorer/${currentProject?.id}`)}>
                            Open Explorer
                        </Button>
                    </div>
                </div>
            </div>
        )
    }
    return (
        <div className="ui-fade-in">
            <div className="ui-card">
                <h4 className="u-section-title">
                    Embedding & Clustering Parameters
                </h4>
                <p className="u-text-body u-text-muted u-mt-0 u-mb-8">
                    Using KNN settings from the previous step.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '1rem' }}>
                    <Input
                        label="Clustering resolution"
                        type="number"
                        step="0.1"
                        value={params.resolution}
                        onChange={(e) => setParams({ ...params, resolution: parseFloat(e.target.value) })}
                    />
                    <Input
                        label="Min distance (UMAP)"
                        type="number"
                        step="0.1"
                        value={params.min_dist}
                        onChange={(e) => setParams({ ...params, min_dist: parseFloat(e.target.value) })}
                    />
                    <Input
                        label="Leiden threads"
                        type="number"
                        min={1}
                        step={1}
                        value={params.n_threads}
                        onChange={(e) => {
                            const next = Math.max(1, Math.trunc(Number(e.target.value) || 1))
                            setParams({ ...params, n_threads: next })
                        }}
                    />
                    <Toggle
                        label="Refinement"
                        checked={params.refine_with_igraph}
                        onChange={(e) => setParams({ ...params, refine_with_igraph: e.target.checked })}
                        falseLabel="Off"
                        trueLabel="Refine"
                        description="Only effective when Leiden threads is greater than 1 (OpenMP mode)."
                    />
                </div>
                <div className="u-flex-gap-4">
                    <Button onClick={handleRun} disabled={isLoading} className="u-flex-1" isLoading={isLoading}>
                        Run UMAP & Clustering
                    </Button>
                    {isEditing && (
                        <Button variant="secondary" className="u-flex-1" onClick={() => setIsEditing(false)}>
                            Cancel
                        </Button>
                    )}
                </div>
            </div>
        </div>
    )
}
