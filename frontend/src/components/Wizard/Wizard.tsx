import React from 'react'
import type { ComponentType } from 'react'
import { useProjectStore } from '../../stores/projectStore'
import UploadStep from './Steps/UploadStep'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import { Toggle } from '../ui/Toggle'
import MetadataStep from './Steps/MetadataStep'
import QCStep from './Steps/QCStep'
import NormalizeStep from './Steps/NormalizeStep'
import PCAStep from './Steps/PCAStep'
import NeighborsStep from './Steps/NeighborsStep'
import UMAPStep from './Steps/UMAPStep'
import AnnotationStep from './Steps/AnnotationStep'
const isSampleBatchKey = (key: string) => {
    const k = key.toLowerCase()
    return k.includes('sample') || k.includes('batch')
}
export default function Wizard() {
    const { currentProject, isLoading, loadingStatus } = useProjectStore()
    const [activeStepKey, setActiveStepKey] = React.useState<string | null>(null)
    const [viewMode, setViewMode] = React.useState<'wizard' | 'code'>('wizard')
    const lastSyncedRef = React.useRef<{ projectId?: string; status?: string }>({})
    const hasMetadataStep = ((currentProject?.obs_keys || []).some(isSampleBatchKey))
    const STEPS = React.useMemo<Array<{ key: string; label: string; component: ComponentType<any> }>>(() => {
        const base = [
            { key: 'created', label: '1. Upload Data', component: UploadStep },
        ]
        if (hasMetadataStep) {
            base.push({ key: 'uploaded', label: '2. Metadata Mapping', component: MetadataStep })
            base.push({ key: 'metadata', label: '3. QC & Preprocessing', component: QCStep })
            base.push({ key: 'qc', label: '4. Normalization', component: NormalizeStep })
            base.push({ key: 'normalized', label: '5. PCA', component: PCAStep })
            base.push({ key: 'pca', label: '6. KNN Graph', component: NeighborsStep })
            base.push({ key: 'neighbors', label: '7. UMAP & Clustering', component: UMAPStep })
            base.push({ key: 'umap', label: '8. Annotation', component: AnnotationStep })
        } else {
            base.push({ key: 'uploaded', label: '2. QC & Preprocessing', component: QCStep })
            base.push({ key: 'qc', label: '3. Normalization', component: NormalizeStep })
            base.push({ key: 'normalized', label: '4. PCA', component: PCAStep })
            base.push({ key: 'pca', label: '5. KNN Graph', component: NeighborsStep })
            base.push({ key: 'neighbors', label: '6. UMAP & Clustering', component: UMAPStep })
            base.push({ key: 'umap', label: '7. Annotation', component: AnnotationStep })
        }
        return base
    }, [hasMetadataStep])
    const renderSpeciesBadge = (species?: string) => {
        if (species === 'human') return <span className="ui-tag ui-tag--status ui-tag--info">Human</span>
        if (species === 'mouse') return <span className="ui-tag ui-tag--status ui-tag--warning">Mouse</span>
        return <span className="ui-tag ui-tag--status">Unknown</span>
    }
    const hasUploadedData = Boolean(
        currentProject &&
        currentProject.status !== 'created' &&
        (currentProject.n_cells || 0) > 0
    )
    const getLatestStepIndex = () => {
        if (!currentProject) return 0
        if (currentProject.status === 'completed') return STEPS.length
        const index = STEPS.findIndex(step => step.key === currentProject.status)
        return index !== -1 ? index : 0
    }
    const latestIndex = getLatestStepIndex()
    const currentIndex = activeStepKey
        ? STEPS.findIndex(s => s.key === activeStepKey)
        : Math.min(latestIndex, STEPS.length - 1)
    const statusToStepKey = React.useMemo(() => {
        if (!currentProject) return 'created'
        const status = currentProject.status
        if (status === 'created') return 'created'
        if (status === 'completed') return 'umap'
        const idx = STEPS.findIndex(s => s.key === status)
        // Keep user on the step that just finished; move forward only on manual Next.
        if (idx > 0) return STEPS[idx - 1].key
        return 'created'
    }, [currentProject?.status, STEPS])
    React.useEffect(() => {
        if (!currentProject) return
        const last = lastSyncedRef.current
        const projectChanged = last.projectId !== currentProject.id
        const statusChanged = last.status !== currentProject.status
        if (projectChanged || statusChanged) {
            setActiveStepKey(statusToStepKey)
            lastSyncedRef.current = { projectId: currentProject.id, status: currentProject.status }
        }
    }, [currentProject?.id, currentProject?.status, hasMetadataStep, statusToStepKey])
    const CurrentStepComponent = STEPS[currentIndex]?.component || UploadStep
    return (
        <div className="ui-layout">
            <aside className="ui-layout__sidebar">
                <div className="ui-project-brief">
                    <h2>{currentProject?.name || 'New Project'}</h2>
                    <div className="meta">
                        {hasUploadedData && currentProject?.n_cells && (
                            <span className="ui-tag ui-tag--status ui-tag--info">{currentProject.n_cells} cells</span>
                        )}
                        {hasUploadedData && currentProject && renderSpeciesBadge(currentProject.species)}
                        {!hasUploadedData && (
                            <span className="ui-tag ui-tag--status ui-tag--neutral">No Data Uploaded</span>
                        )}
                        {currentProject?.status === 'completed' && (
                            <span className="ui-tag ui-tag--status ui-tag--success">Analyzed</span>
                        )}
                    </div>
                </div>
                <div className="ui-stepper">
                    {STEPS.map((step, index) => {
                        const isActive = index === currentIndex
                        const isCompleted = index < latestIndex
                        const isDisabled = index > latestIndex
                        return (
                            <div
                                key={step.key}
                                className={`ui-stepper__item ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''} ${isDisabled ? 'disabled' : ''}`}
                                onClick={() => !isDisabled && setActiveStepKey(step.key)}
                            >
                                <div className="ui-stepper__icon">{isCompleted ? '✓' : index + 1}</div>
                                <div className="ui-stepper__label">{step.label.split('. ')[1]}</div>
                            </div>
                        )
                    })}
                </div>
                <div className="ui-sidebar-footer">
                    <div className="u-w-full u-mb-3">
                        <Toggle
                            checked={viewMode === 'code'}
                            onChange={(e) => setViewMode(e.target.checked ? 'code' : 'wizard')}
                            falseLabel="Steps"
                            trueLabel="Code"
                            containerClassName="u-w-full"
                            equalWidth={true}
                        />
                    </div>
                    <div className="u-text-2xs u-text-muted u-text-center">
                        Analysis Progress
                    </div>
                </div>
            </aside>
            <main className="ui-layout__content">
                {isLoading && (
                    <div className="ui-progress__track ui-wizard-progress-wrap">
                        <div className="ui-progress__bar"></div>
                        <div className="ui-wizard-progress-label">
                            {loadingStatus || 'Processing...'}
                        </div>
                    </div>
                )}
                {viewMode === 'wizard' ? (
                    <CurrentStepComponent onNext={() => {
                        if (currentIndex < STEPS.length - 1) {
                            setActiveStepKey(STEPS[currentIndex + 1].key)
                        }
                    }} />
                ) : (
                    <CodeViewer />
                )}
            </main>
        </div>
    )
}
function CodeViewer() {
    const { exportCode, currentProject } = useProjectStore()
    const [code, setCode] = React.useState('')
    const [format, setFormat] = React.useState<'python' | 'notebook'>('python')
    React.useEffect(() => {
        if (currentProject) {
            exportCode(format).then(setCode)
        }
    }, [currentProject?.id, format])
    const handleDownload = () => {
        const blob = new Blob([code], { type: 'text/plain' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `analysis.${format === 'python' ? 'py' : 'ipynb'}`
        a.click()
    }
    return (
        <div className="ui-fade-in">
            <div className="ui-card">
                <h4 className="u-section-title">
                    Generated Analysis Code
                </h4>
                <div className="ui-card__header-row">
                    <Select
                        value={format}
                        onChange={(e) => setFormat(e.target.value as 'python' | 'notebook')}
                        containerClassName="u-w-200"
                    >
                        <option value="python">Python Script</option>
                        <option value="notebook">Jupyter Notebook</option>
                    </Select>
                    <Button onClick={handleDownload} variant="secondary">Download Code</Button>
                </div>
                <div className="ui-code-block">
                    <pre className="ui-code-pre">
                        <code>{code}</code>
                    </pre>
                </div>
            </div>
        </div>
    )
}
