import { useState, useEffect, useRef } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import Plot from '../../Plots/UMAPPlot'
import { Toggle } from '../../ui/Toggle'
import { Input } from '../../ui/Input'
import { Select } from '../../ui/Select'
import { Button } from '../../ui/Button'
export default function PCAStep(props: { onNext: () => void }) {
    const navigate = useNavigate()
    const { currentProject, runAnalysisStep, getPlotData, isLoading } = useProjectStore()
    const [variancePlot, setVariancePlot] = useState<any>(null)
    const [pcaPlot, setPcaPlot] = useState<any>(null)
    const [obsKeys, setObsKeys] = useState<string[]>(currentProject?.obs_keys || [])
    const [isEditing, setIsEditing] = useState(false)
    const [params, setParams] = useState({
        n_comps: 50,
        batch_correction: false,
        batch_method: 'combat',
        batch_key: currentProject?.batch_key || ''
    })
    const didLoadPlots = useRef(false)
    useEffect(() => {
        didLoadPlots.current = false
        setVariancePlot(null)
        setPcaPlot(null)
    }, [currentProject?.id])
    useEffect(() => {
        if ((currentProject?.status === 'pca' || currentProject?.status === 'neighbors' || currentProject?.status === 'umap' || currentProject?.status === 'completed') && currentProject?.id) {
            if (didLoadPlots.current) return
            didLoadPlots.current = true
            loadPlots()
            // If we landed here and it's already completed, default to not editing
            if (!isEditing) setIsEditing(false)
        }
    }, [currentProject?.id, currentProject?.status])
    useEffect(() => {
        setObsKeys(currentProject?.obs_keys || [])
    }, [currentProject?.obs_keys, currentProject?.id])
    useEffect(() => {
        const fetchObsKeys = async () => {
            if (!currentProject?.id) return
            if ((currentProject?.obs_keys || []).length > 0) return
            try {
                const response = await fetch(`/api/projects/${currentProject.id}/data-keys`)
                if (!response.ok) return
                const data = await response.json()
                const cols = Array.isArray(data?.obs?.columns) ? data.obs.columns : []
                if (cols.length > 0) setObsKeys(cols)
            } catch (e) {
                console.error('Failed to fetch obs keys for PCA batch selection:', e)
            }
        }
        fetchObsKeys()
    }, [currentProject?.id, currentProject?.obs_keys])
    useEffect(() => {
        const availableKeys = obsKeys
        const preferredKey = currentProject?.batch_key || 'batch'
        const resolvedKey = availableKeys.includes(preferredKey)
            ? preferredKey
            : (availableKeys.length > 0 ? availableKeys[0] : '')
        setParams(prev => ({ ...prev, batch_key: resolvedKey }))
    }, [currentProject?.batch_key, obsKeys])
    const loadPlots = async () => {
        try {
            const variance = await getPlotData('pca_variance', { ignoreFilters: true })
            const pca = await getPlotData('pca_scatter', { ignoreFilters: true })
            if (variance) setVariancePlot(variance)
            if (pca) setPcaPlot(pca)
        } catch (e) {
            console.error('Error loading PCA plots:', e)
        }
    }
    const handleRun = async () => {
        await runAnalysisStep('pca', params)
        setIsEditing(false)
    }
    const showResults = (currentProject?.status === 'pca' || currentProject?.status === 'neighbors' || currentProject?.status === 'umap' || currentProject?.status === 'completed') && !isEditing
    if (showResults) {
        return (
            <div className="ui-fade-in">
                <div className="ui-card">
                    <div className="ui-card__header-row">
                        <h4 className="u-success-title">
                            <span className="u-checkmark">✓</span> PCA Complete
                        </h4>
                        <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>
                            Edit Parameters
                        </Button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '1rem' }}>
                        <div className="plot-container-mini">
                            {variancePlot ? <Plot data={variancePlot.data} layout={variancePlot.layout} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading...</div>}
                        </div>
                        <div className="plot-container-mini">
                            {pcaPlot ? <Plot data={pcaPlot.data} layout={pcaPlot.layout} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading...</div>}
                        </div>
                    </div>
                    <div className="u-flex-gap-4">
                        <Button onClick={props.onNext} className="u-flex-1">
                            Next Step: KNN Graph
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
                    PCA Parameters
                </h4>
                <div style={{ maxWidth: '400px', marginBottom: '2rem' }}>
                    <Input
                        label="Number of principal components"
                        type="number"
                        value={params.n_comps}
                        onChange={(e) => setParams({ ...params, n_comps: parseInt(e.target.value) })}
                        description="Recommended: 30-50 components for most datasets."
                    />
                </div>
                <div style={{ marginBottom: '2rem' }}>
                    <Toggle
                        label="Batch Correction"
                        className="u-mb-4"
                        checked={params.batch_correction}
                        onChange={(e) => setParams({ ...params, batch_correction: e.target.checked })}
                        falseLabel="Off"
                        trueLabel="Batch Correction"
                    />
                    {params.batch_correction && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}>
                            <Select
                                label="Batch Method"
                                value={params.batch_method}
                                onChange={(e) => setParams({ ...params, batch_method: e.target.value })}
                            >
                                <option value="combat">Combat</option>
                                <option value="harmony">Harmony</option>
                            </Select>
                            <Select
                                label="Batch Key (obs column)"
                                value={params.batch_key}
                                onChange={(e) => setParams({ ...params, batch_key: e.target.value })}
                            >
                                {obsKeys.length === 0 ? (
                                    <option value="">No obs columns available</option>
                                ) : (
                                    obsKeys.map((key: string) => (
                                        <option key={key} value={key}>{key}</option>
                                    ))
                                )}
                            </Select>
                        </div>
                    )}
                </div>
                <div className="u-flex-gap-4">
                    <Button onClick={handleRun} disabled={isLoading} className="u-flex-1" isLoading={isLoading}>
                        Run PCA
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
