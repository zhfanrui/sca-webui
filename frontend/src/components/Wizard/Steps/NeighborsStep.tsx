import { useState, useEffect } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import { Input } from '../../ui/Input'
import { Button } from '../../ui/Button'
export default function NeighborsStep({ onNext }: { onNext: () => void }) {
    const navigate = useNavigate()
    const { currentProject, runAnalysisStep, isLoading } = useProjectStore()
    const [isEditing, setIsEditing] = useState(false)
    const [params, setParams] = useState({
        n_neighbors: 10,
        n_pcs: 40,
    })
    useEffect(() => {
        const neighborsHistory = currentProject?.analysis_history?.find((h: any) => h.step === 'neighbors')
        if (neighborsHistory?.params) {
            setParams(prev => ({ ...prev, ...neighborsHistory.params }))
        }
    }, [currentProject?.id, currentProject?.analysis_history])
    useEffect(() => {
        if (currentProject?.status === 'pca') {
            setIsEditing(true)
        } else if (
            currentProject?.status === 'neighbors' ||
            currentProject?.status === 'umap' ||
            currentProject?.status === 'completed'
        ) {
            setIsEditing(false)
        }
    }, [currentProject?.status])
    const handleRun = async () => {
        await runAnalysisStep('neighbors', params)
        setIsEditing(false)
    }
    const showResults = (
        currentProject?.status === 'neighbors' ||
        currentProject?.status === 'umap' ||
        currentProject?.status === 'completed'
    ) && !isEditing
    if (showResults) {
        return (
            <div className="ui-fade-in">
                <div className="ui-card">
                    <div className="ui-card__header-row">
                        <h4 className="u-success-title">
                            <span className="u-checkmark">✓</span> KNN Graph Complete
                        </h4>
                        <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>
                            Edit Parameters
                        </Button>
                    </div>
                    <p className="u-text-body u-text-muted u-mb-6">
                        Neighbor graph has been computed and will be reused by clustering/UMAP reruns.
                    </p>
                    <div className="ui-metric-panel u-grid-2 u-gap-4">
                        <div className="data-item-simple">
                            <label className="u-metric-label">n_neighbors</label>
                            <div className="u-metric-value">{params.n_neighbors}</div>
                        </div>
                        <div className="data-item-simple">
                            <label className="u-metric-label">n_pcs</label>
                            <div className="u-metric-value">{params.n_pcs}</div>
                        </div>
                    </div>
                    <div className="u-flex-gap-4">
                        <Button onClick={onNext} className="u-flex-1">
                            Next Step: UMAP & Clustering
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
                    KNN Graph Parameters
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.5rem', marginBottom: '2rem' }}>
                    <Input
                        label="Number of neighbors"
                        type="number"
                        min="2"
                        value={params.n_neighbors}
                        onChange={(e) => setParams({ ...params, n_neighbors: parseInt(e.target.value || '10') })}
                    />
                    <Input
                        label="Number of PCs to use"
                        type="number"
                        min="1"
                        value={params.n_pcs}
                        onChange={(e) => setParams({ ...params, n_pcs: parseInt(e.target.value || '40') })}
                    />
                </div>
                <div className="u-flex-gap-4">
                    <Button onClick={handleRun} disabled={isLoading} className="u-flex-1" isLoading={isLoading}>
                        Run KNN Graph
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
