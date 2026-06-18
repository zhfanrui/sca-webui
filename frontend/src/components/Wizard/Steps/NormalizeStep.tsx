import { useState, useEffect } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import { Toggle } from '../../ui/Toggle'
import { Input } from '../../ui/Input'
import { Button } from '../../ui/Button'
export default function NormalizeStep(props: { onNext: () => void }) {
    const navigate = useNavigate()
    const { currentProject, runAnalysisStep, isLoading } = useProjectStore()
    const [isEditing, setIsEditing] = useState(false)
    const [params, setParams] = useState({
        target_sum: 10000,
        log_transform: true,
        hvg: true,
        min_mean: 0.0125,
        max_mean: 3,
        min_disp: 0.5
    })
    useEffect(() => {
        // Default to results if already normalized or later
        if (currentProject?.status !== 'created' &&
            currentProject?.status !== 'uploaded' &&
            currentProject?.status !== 'qc') {
            setIsEditing(false)
        }
    }, [currentProject?.status])
    const handleRun = async () => {
        await runAnalysisStep('normalize', params)
        setIsEditing(false)
    }
    const showResults = (currentProject?.status === 'normalized' ||
        currentProject?.status === 'pca' ||
        currentProject?.status === 'neighbors' ||
        currentProject?.status === 'umap' ||
        currentProject?.status === 'completed') && !isEditing
    const normalizeHistory = currentProject?.analysis_history?.find((h: any) => h.step === 'normalize')
    const wasHVGCalculated = normalizeHistory?.params?.hvg ?? true
    if (showResults) {
        return (
            <div className="ui-fade-in">
                <div className="ui-card">
                    <div className="ui-card__header-row">
                        <h4 className="u-success-title">
                            <span className="u-checkmark">✓</span> Normalization Complete
                        </h4>
                        <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>
                            Edit Parameters
                        </Button>
                    </div>
                    <div style={{ padding: '1rem', background: '#f8fafc', borderRadius: '8px', marginBottom: '2rem' }}>
                        <p className="u-m-0 u-text-body">
                            Data has been normalized to <strong>{params.target_sum.toLocaleString()}</strong> counts per cell
                            {wasHVGCalculated ? ' and highly variable genes have been identified' : ''}.
                        </p>
                    </div>
                    <div className="u-flex-gap-4">
                        <Button onClick={props.onNext} className="u-flex-1">
                            Next Step: PCA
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
                    Normalization Parameters
                </h4>
                <div
                    className="ui-checkbox__group"
                    style={{ marginBottom: '2rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}
                >
                    <Toggle
                        checked={params.log_transform}
                        onChange={(e) => setParams({ ...params, log_transform: e.target.checked })}
                        falseLabel="Off"
                        trueLabel="Log transform (log1p)"
                    />
                    <Toggle
                        checked={params.hvg}
                        onChange={(e) => setParams({ ...params, hvg: e.target.checked })}
                        falseLabel="Off"
                        trueLabel="Identify HVG"
                    />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
                    <Input
                        label="Target sum (counts per cell)"
                        type="number"
                        value={params.target_sum}
                        onChange={(e) => setParams({ ...params, target_sum: parseInt(e.target.value) })}
                    />
                    {params.hvg && (
                        <>
                            <Input
                                label="Min mean"
                                type="number"
                                step="0.001"
                                value={params.min_mean}
                                onChange={(e) => setParams({ ...params, min_mean: parseFloat(e.target.value) })}
                            />
                            <Input
                                label="Max mean"
                                type="number"
                                value={params.max_mean}
                                onChange={(e) => setParams({ ...params, max_mean: parseFloat(e.target.value) })}
                            />
                            <Input
                                label="Min dispersion"
                                type="number"
                                step="0.1"
                                value={params.min_disp}
                                onChange={(e) => setParams({ ...params, min_disp: parseFloat(e.target.value) })}
                            />
                        </>
                    )}
                </div>
                <div className="u-flex-gap-4">
                    <Button onClick={handleRun} disabled={isLoading} className="u-flex-1" isLoading={isLoading}>
                        Run Normalization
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
