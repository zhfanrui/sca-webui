import { useState, useEffect } from 'react'
import { useProjectStore } from '../../stores/projectStore'
import GeneSearchInput from '../Common/GeneSearchInput'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
interface DetailColumn {
    name: string
    dtype: string
    is_numeric: boolean
}
interface LeftSidebarProps {
    availableObsColumns?: DetailColumn[]
    availableEmbeddings?: string[]
}
export default function LeftSidebar({ availableObsColumns = [], availableEmbeddings = [] }: LeftSidebarProps) {
    const {
        currentProject,
        activeFilters,
        setFilter,
        clearFilters,
        plotSettings,
        setPlotSettings,
    } = useProjectStore()
    const hasActiveFilters = Object.keys(activeFilters.categorical).length > 0 ||
        Object.keys(activeFilters.numerical).length > 0
    const [columnValues, setColumnValues] = useState<Record<string, string[]>>({})
    const [expandedCol, setExpandedCol] = useState<string | null>(null)
    const [geneInputValues, setGeneInputValues] = useState('')
    const [isGeneMode, setIsGeneMode] = useState(false)
    // Sync local gene state with global settings
    useEffect(() => {
        const isKnown = availableObsColumns.some(c => c.name === plotSettings?.colorBy)
        if (!isKnown && plotSettings?.colorBy) {
            setIsGeneMode(true)
            setGeneInputValues(plotSettings.colorBy)
        } else if (isKnown || !plotSettings?.colorBy) {
            if (isKnown) setIsGeneMode(false)
        }
    }, [plotSettings?.colorBy, availableObsColumns])
    const handleGeneSubmit = (val?: string) => {
        const finalVal = val || geneInputValues
        if (finalVal.trim()) {
            setPlotSettings({ colorBy: finalVal.trim() })
            setGeneInputValues(finalVal.trim())
        }
    }
    // Initialize default embedding if needed
    useEffect(() => {
        if (availableEmbeddings.length > 0 && !plotSettings?.embedding) {
            const preferred = ['umap', 'tsne', 'pca'].find(e => availableEmbeddings.includes(e))
            setPlotSettings({ embedding: preferred || availableEmbeddings[0] })
        }
    }, [availableEmbeddings, plotSettings])
    // Reset local expanded/cache UI when project columns change
    useEffect(() => {
        setColumnValues({})
        setExpandedCol(null)
    }, [availableObsColumns.map(c => c.name).join('|')])
    const toggleExpand = (col: string) => {
        setExpandedCol(expandedCol === col ? null : col)
        if (expandedCol !== col && !columnValues[col]) {
            fetchValues(col)
        }
    }
    const fetchValues = async (col: string) => {
        if (!currentProject) return
        try {
            const res = await fetch(`/api/projects/${currentProject.id}/column/${col}/values`);
            if (res.ok) {
                const data = await res.json();
                setColumnValues(prev => ({ ...prev, [col]: data.values }));
            }
        } catch (e) {
            console.error(e)
        }
    }
    const handleMinMaxChange = (col: string, type: 'min' | 'max', value: string) => {
        const current = activeFilters.numerical[col] || {}
        const numValue = value === '' ? undefined : Number(value)
        const newRange = { ...current }
        if (numValue === undefined) {
            delete newRange[type]
        } else {
            newRange[type] = numValue
        }
        if (newRange.min === undefined && newRange.max === undefined) {
            setFilter('numerical', col, null)
        } else {
            setFilter('numerical', col, newRange)
        }
    }
    return (
        <div className="ui-pane ui-pane--left">
            <div style={{ padding: '1rem', borderBottom: '1px solid var(--border)' }}>
                <h3 className="ui-panel-header">Controls</h3>
                <Select
                    label="Embedding"
                    containerClassName="u-mb-4"
                    value={plotSettings?.embedding || ''}
                    onChange={(e) => setPlotSettings({ embedding: e.target.value })}
                >
                    {availableEmbeddings.map(e => <option key={e} value={e}>{e.toUpperCase()}</option>)}
                </Select>
                <Select
                    label="Color By"
                    containerClassName="u-mb-2"
                    value={isGeneMode ? '__gene__' : (plotSettings?.colorBy || '')}
                    onChange={(e) => {
                        const val = e.target.value
                        if (val === '__gene__') {
                            setIsGeneMode(true)
                            setPlotSettings({ colorBy: '' })
                            setGeneInputValues('')
                        } else {
                            setIsGeneMode(false)
                            setPlotSettings({ colorBy: val })
                        }
                    }}
                >
                    <option value="">None (Single Color)</option>
                    <option value="__gene__">Gene Expression...</option>
                    <optgroup label="Metadata">
                        {availableObsColumns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </optgroup>
                </Select>
                {isGeneMode && (
                    <div className="u-mb-4">
                        <div className="u-flex u-items-center u-gap-2">
                            <GeneSearchInput
                                value={geneInputValues}
                                onChange={setGeneInputValues}
                                onSelected={handleGeneSubmit}
                                placeholder="Enter gene name..."
                                className="u-flex-1"
                                size="sm"
                                autoFocus
                            />
                            <Button
                                size="sm"
                                onClick={() => handleGeneSubmit()}
                                style={{ padding: '0 1rem' }}
                            >
                                Go
                            </Button>
                        </div>
                        <small className="u-text-xs u-mt-2 u-block">
                            Type a gene, then press Enter or click Go
                        </small>
                    </div>
                )}
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem' }}>
                <h3 className="ui-panel-header">Observation Data</h3>
                {availableObsColumns.map(col => {
                    const isActive = (activeFilters.categorical[col.name] !== undefined) || (activeFilters.numerical[col.name] !== undefined)
                    const isExpanded = expandedCol === col.name
                    return (
                        <div key={col.name} style={{ marginBottom: '0.5rem', border: '1px solid var(--border)', borderRadius: '8px', overflow: 'hidden' }}>
                            <div
                                onClick={() => toggleExpand(col.name)}
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    cursor: 'pointer',
                                    padding: '0.75rem 1rem',
                                    backgroundColor: isActive ? 'var(--primary-light)' : (isExpanded ? 'var(--bg-main)' : 'transparent'),
                                    fontWeight: 600,
                                    transition: 'var(--transition)'
                                }}
                            >
                                <span className={isActive ? 'ui-pane__col-name is-active' : 'ui-pane__col-name'}>{col.name}</span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <span className="ui-pane__col-type">
                                        {col.is_numeric ? '#' : 'Aa'}
                                    </span>
                                </div>
                            </div>
                            {isExpanded && col.is_numeric && (
                                <div className="u-panel-section">
                                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                                        <div className="u-flex-1">
                                            <Input
                                                label={<span className="u-text-2xs u-mb-1 u-block">Min</span>}
                                                type="number"
                                                className="u-input-compact"
                                                placeholder="Min"
                                                value={activeFilters.numerical[col.name]?.min ?? ''}
                                                onChange={(e) => handleMinMaxChange(col.name, 'min', e.target.value)}
                                            />
                                        </div>
                                        <div className="u-flex-1">
                                            <Input
                                                label={<span className="u-text-2xs u-mb-1 u-block">Max</span>}
                                                type="number"
                                                className="u-input-compact"
                                                placeholder="Max"
                                                value={activeFilters.numerical[col.name]?.max ?? ''}
                                                onChange={(e) => handleMinMaxChange(col.name, 'max', e.target.value)}
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}
                            {isExpanded && !col.is_numeric && (
                                <div className="u-panel-section">
                                    {(() => {
                                        const hasLoadedValues = Object.prototype.hasOwnProperty.call(columnValues, col.name)
                                        const values = columnValues[col.name] || []
                                        return (
                                            <Select
                                                multiple
                                                style={{ height: '180px', padding: '0.5rem' }}
                                                value={activeFilters.categorical[col.name] || []}
                                                onChange={(e) => {
                                                    const selected = Array.from(e.target.selectedOptions, option => option.value);
                                                    setFilter('categorical', col.name, selected);
                                                }}
                                            >
                                                {!hasLoadedValues ? (
                                                    <option disabled>Loading...</option>
                                                ) : values.length > 0 ? (
                                                    values.map((val: string) => (
                                                        <option key={val} value={val}>{val}</option>
                                                    ))
                                                ) : (
                                                    <option disabled>No values</option>
                                                )}
                                            </Select>
                                        )
                                    })()}
                                    <small className="u-text-xs u-mt-2 u-block">
                                        Cmd/Ctrl + Click to select multiple
                                    </small>
                                </div>
                            )}
                        </div>
                    )
                })}
                <Button
                    variant="secondary"
                    onClick={clearFilters}
                    disabled={!hasActiveFilters}
                    style={{
                        width: '100%',
                        marginTop: '1.5rem',
                        padding: 'var(--space-3)',
                        backgroundColor: hasActiveFilters ? 'var(--danger-surface)' : 'var(--bg-main)',
                        color: hasActiveFilters ? 'var(--danger)' : 'var(--text-muted)',
                        border: hasActiveFilters ? '1px solid var(--danger-border)' : '1px solid var(--border)',
                        cursor: hasActiveFilters ? 'pointer' : 'not-allowed',
                        transition: 'var(--transition)',
                        boxShadow: 'none',
                        fontWeight: 600
                    }}
                >
                    Clear All Filters
                </Button>
            </div>
        </div>
    )
}
