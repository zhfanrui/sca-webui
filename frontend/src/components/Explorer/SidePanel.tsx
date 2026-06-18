import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useProjectStore } from '../../stores/projectStore'
import GeneSearchInput from '../Common/GeneSearchInput'
import { Toggle } from '../ui/Toggle'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
interface DetailColumn {
    name: string
    dtype: string
    is_numeric: boolean
}
interface SidePanelProps {
    availableObsColumns?: DetailColumn[]
    hasSpatialCoords?: boolean
    onShowAnalysisBundle?: (bundle: any) => void
}
type AccordionSection = 'secondary' | 'spatial' | 'subset' | 'de' | 'export' | ''
export default function SidePanel({ availableObsColumns = [], hasSpatialCoords = false, onShowAnalysisBundle }: SidePanelProps) {
    const [plotType, setPlotType] = useState('barplot')
    const [plotParams, setPlotParams] = useState<any>({})
    const [geneBarLoopMode, setGeneBarLoopMode] = useState(false)
    const [openSection, setOpenSection] = useState<AccordionSection>('secondary')
    const columnNames = availableObsColumns.map(c => c.name)
    // Update groupby options when available columns change
    useEffect(() => {
        if (columnNames.length === 0) return
        const preferred = ['leiden', 'louvain', 'cell_type', 'sample'].find(c => columnNames.includes(c))
        setPlotParams((prev: any) => {
            if (prev?.groupby) return prev
            return { ...prev, groupby: preferred || columnNames[0] }
        })
    }, [columnNames.join('|')])
    const [tableTopN, setTableTopN] = useState(20)
    // Subset creation state
    const [isSubsetModalOpen, setIsSubsetModalOpen] = useState(false)
    const [subsetName, setSubsetName] = useState('')
    const [isCreatingSubset, setIsCreatingSubset] = useState(false)
    const { currentProject, createSubset, getObsValues, runAnalysisAndBuildBundle } = useProjectStore()
    const navigate = useNavigate()
    // Differential expression state
    const [deSubsetColumn, setDeSubsetColumn] = useState('')
    const [deSubsetOptions, setDeSubsetOptions] = useState<string[]>([])
    const [deSubsetValues, setDeSubsetValues] = useState<string[]>([])
    const [deLoopSubsetGroups, setDeLoopSubsetGroups] = useState(true)
    const [deGroupByColumn, setDeGroupByColumn] = useState('')
    const [deGroupOptions, setDeGroupOptions] = useState<string[]>([])
    const [deGroupA, setDeGroupA] = useState('')
    const [deGroupB, setDeGroupB] = useState('rest')
    const [deTopN, setDeTopN] = useState(20)
    const [deLoading, setDeLoading] = useState(false)
    const [deError, setDeError] = useState<string | null>(null)
    const [deStatus, setDeStatus] = useState<string | null>(null)
    const [enrichLoading, setEnrichLoading] = useState(false)
    const [enrichTopGenes, setEnrichTopGenes] = useState(200)
    const [enrichTopTerms, setEnrichTopTerms] = useState(15)
    const [enrichAdjP, setEnrichAdjP] = useState(0.05)
    const [enrichMinGenes, setEnrichMinGenes] = useState(5)
    const [enrichGeneSet, setEnrichGeneSet] = useState('auto')
    const [enrichGeneDirection, setEnrichGeneDirection] = useState<'up' | 'down' | 'both'>('both')
    const [proximityCellLabelColumn, setProximityCellLabelColumn] = useState('')
    const [proximityGroupByColumn, setProximityGroupByColumn] = useState('')
    const [proximityNeighborMode, setProximityNeighborMode] = useState<'knn' | 'radius' | 'both'>('knn')
    const [proximityK, setProximityK] = useState(6)
    const [proximityRadius, setProximityRadius] = useState('')
    const [proximityMetricNnFreq, setProximityMetricNnFreq] = useState(true)
    const [proximityMetricMeanDist, setProximityMetricMeanDist] = useState(false)
    const [proximityMetricEnrichment, setProximityMetricEnrichment] = useState(false)
    const [proximityIncludeDirected, setProximityIncludeDirected] = useState(true)
    const [proximityIncludeUndirected, setProximityIncludeUndirected] = useState(false)
    const [proximityMinCellsPerType, setProximityMinCellsPerType] = useState(20)
    const [proximityTopNPairs, setProximityTopNPairs] = useState(500)
    const [proximityLoading, setProximityLoading] = useState(false)
    useEffect(() => {
        if (columnNames.length === 0) return
        if (!deSubsetColumn) {
            const preferredSubset = ['sample', 'batch', 'condition', 'dataset', 'orig.ident', 'leiden'].find(c => columnNames.includes(c))
            setDeSubsetColumn(preferredSubset || columnNames[0])
        }
        if (!deGroupByColumn) {
            const preferredGroup = ['leiden', 'cell_type', 'sample', 'batch'].find(c => columnNames.includes(c))
            setDeGroupByColumn(preferredGroup || columnNames[0])
        }
        if (!proximityCellLabelColumn) {
            const preferredLabel = ['cell_type', 'leiden', 'louvain'].find(c => columnNames.includes(c))
            setProximityCellLabelColumn(preferredLabel || columnNames[0])
        }
        if (!proximityGroupByColumn) {
            const preferredGroup = ['sample', 'batch'].find(c => columnNames.includes(c))
            setProximityGroupByColumn(preferredGroup || '')
        }
    }, [columnNames.join('|')])
    useEffect(() => {
        let cancelled = false
        const loadSubsetOptions = async () => {
            if (!deSubsetColumn) return
            const res = await getObsValues(deSubsetColumn)
            if (cancelled) return
            const values = (res?.values || []).map(String)
            setDeSubsetOptions(values)
            if (deSubsetValues.length === 0) {
                setDeSubsetValues(values)
            } else {
                setDeSubsetValues(prev => prev.filter(v => values.includes(v)))
            }
        }
        loadSubsetOptions()
        return () => { cancelled = true }
    }, [deSubsetColumn])
    useEffect(() => {
        let cancelled = false
        const loadGroupOptions = async () => {
            if (!deGroupByColumn) return
            const res = await getObsValues(deGroupByColumn)
            if (cancelled) return
            const values = (res?.values || []).map(String)
            setDeGroupOptions(values)
            if (!values.includes(deGroupA)) setDeGroupA(values[0] || '')
            if (deGroupB !== 'rest' && !values.includes(deGroupB)) setDeGroupB('rest')
        }
        loadGroupOptions()
        return () => { cancelled = true }
    }, [deGroupByColumn])
    useEffect(() => {
        let cancelled = false
        const loadGlobalTableTopN = async () => {
            try {
                const response = await fetch('/api/settings')
                if (!response.ok) return
                const settings = await response.json()
                if (cancelled) return
                const n = Number(settings?.results_table_top_n_default)
                if (Number.isFinite(n)) {
                    setTableTopN(Math.max(1, Math.min(200, n)))
                }
            } catch {
                // Keep local default on failure.
            }
        }
        loadGlobalTableTopN()
        return () => { cancelled = true }
    }, [])
    const handleCreateSubset = async () => {
        if (!subsetName.trim()) return
        setIsCreatingSubset(true)
        try {
            const newProject = await createSubset(subsetName.trim())
            setIsSubsetModalOpen(false)
            navigate(`/?highlight=${newProject.id}`)
        } catch (e) {
            alert('Failed to create subset: ' + (e as Error).message)
        } finally {
            setIsCreatingSubset(false)
        }
    }
    const handleCreateBackup = async () => {
        if (!currentProject?.id) return
        const d = new Date()
        const p = (n: number) => String(n).padStart(2, '0')
        const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
        const backupName = `${currentProject.name} (Backup ${stamp})`
        setIsCreatingSubset(true)
        try {
            const newProject = await createSubset(backupName, { categorical: {}, numerical: {} }, true)
            navigate(`/?highlight=${newProject.id}`)
        } catch (e) {
            alert('Failed to create backup: ' + (e as Error).message)
        } finally {
            setIsCreatingSubset(false)
        }
    }
    const handleGeneratePlot = async () => {
        setDeError(null)
        setDeStatus(null)
        try {
            const bundle = await runAnalysisAndBuildBundle('plot', {
                plotType,
                plotParams: plotType === 'gene_barplot'
                    ? { ...plotParams, loop_mode: geneBarLoopMode }
                    : plotParams,
                tableTopN,
            })
            if (onShowAnalysisBundle) onShowAnalysisBundle(bundle)
            setDeStatus('Plot generated. Results shown in Results tab.')
        } catch (e) {
            setDeError((e as Error).message)
        }
    }
    const handleRunDifferential = async () => {
        setDeError(null)
        setDeStatus(null)
        if (!deSubsetColumn || !deGroupByColumn || !deGroupA || deSubsetValues.length === 0) {
            setDeError('Please configure DE parameters first.')
            return
        }
        setDeLoading(true)
        try {
            const bundle = await runAnalysisAndBuildBundle('de', {
                deParams: {
                    subset_column: deSubsetColumn,
                    subset_values: deSubsetValues,
                    loop_subset_groups: deLoopSubsetGroups,
                    groupby_column: deGroupByColumn,
                    group_a: deGroupA,
                    group_b: deGroupB,
                    n_top: deTopN,
                    method: 'wilcoxon',
                },
                tableTopN,
            })
            if (onShowAnalysisBundle) onShowAnalysisBundle(bundle)
            setDeStatus('DE completed. Results shown in Results tab.')
        } catch (e) {
            setDeError((e as Error).message)
        } finally {
            setDeLoading(false)
        }
    }
    const handleRunEnrichment = async () => {
        setDeError(null)
        setDeStatus(null)
        if (!deSubsetColumn || !deGroupByColumn || !deGroupA || deSubsetValues.length === 0) {
            setDeError('Please configure DE parameters first.')
            return
        }
        setEnrichLoading(true)
        try {
            const bundle = await runAnalysisAndBuildBundle('enrichment', {
                deParams: {
                    subset_column: deSubsetColumn,
                    subset_values: deSubsetValues,
                    loop_subset_groups: deLoopSubsetGroups,
                    groupby_column: deGroupByColumn,
                    group_a: deGroupA,
                    group_b: deGroupB,
                    n_top: deTopN,
                    method: 'wilcoxon',
                },
                enrichment: {
                    gene_set: enrichGeneSet,
                    gene_direction: enrichGeneDirection,
                    top_genes: enrichTopGenes,
                    top_terms: enrichTopTerms,
                    adjusted_p_cutoff: enrichAdjP,
                    min_genes: enrichMinGenes,
                },
                tableTopN,
            })
            if (onShowAnalysisBundle) onShowAnalysisBundle(bundle)
            setDeStatus('Enrichment completed. Results shown in Results tab.')
        } catch (e) {
            setDeError((e as Error).message)
        } finally {
            setEnrichLoading(false)
        }
    }
    const handleRunSpatialProximity = async () => {
        setDeError(null)
        setDeStatus(null)
        const metrics: Array<'nn_freq' | 'mean_nn_dist' | 'enrichment'> = []
        if (proximityMetricNnFreq) metrics.push('nn_freq')
        if (proximityMetricMeanDist) metrics.push('mean_nn_dist')
        if (proximityMetricEnrichment) metrics.push('enrichment')
        if (!proximityCellLabelColumn) {
            setDeError('Please select a cell label column for spatial proximity.')
            return
        }
        if (metrics.length === 0) {
            setDeError('Please select at least one metric.')
            return
        }
        if (!proximityIncludeDirected && !proximityIncludeUndirected) {
            setDeError('Please enable directed and/or undirected output.')
            return
        }
        setProximityLoading(true)
        try {
            const bundle = await runAnalysisAndBuildBundle('spatial_proximity', {
                proximityParams: {
                    cell_label_column: proximityCellLabelColumn,
                    groupby_column: proximityGroupByColumn || undefined,
                    neighbor_mode: proximityNeighborMode,
                    k: proximityK,
                    radius: proximityRadius.trim() ? Number(proximityRadius) : null,
                    metrics,
                    include_directed: proximityIncludeDirected,
                    include_undirected: proximityIncludeUndirected,
                    min_cells_per_type: proximityMinCellsPerType,
                    top_n_pairs: proximityTopNPairs,
                },
                tableTopN,
            })
            if (onShowAnalysisBundle) onShowAnalysisBundle(bundle)
            setDeStatus('Spatial proximity completed. Results shown in Results tab.')
        } catch (e) {
            setDeError((e as Error).message)
        } finally {
            setProximityLoading(false)
        }
    }
    const toggleSection = (section: AccordionSection) => {
        setOpenSection(section)
    }
    return (
        <div className="u-p-4">
            <div className="ui-accordion">
                <div className={`ui-accordion__section ${openSection === 'secondary' ? 'open' : ''}`}>
                    <Button variant="secondary" className="ui-accordion__header" onClick={() => toggleSection('secondary')}>
                        <span>Results & Plots</span>
                        <span className="ui-accordion__icon">▾</span>
                    </Button>
                    <div className="ui-accordion__content">
                        <div className="u-mb-3">
                            <Select label="Plot type:" value={plotType} onChange={(e) => setPlotType(e.target.value)} containerClassName="u-m-0">
                                <option value="barplot">Cell Proportion Bar Plot</option>
                                <option value="gene_barplot">Gene Expression Bar Plot</option>
                                <option value="dotplot">Gene Expression Dot Plot</option>
                                <option value="comparison_dotplot">Comparison Dot Plot (Dual Categorical)</option>
                                <option value="violin">Violin Plot</option>
                            </Select>
                        </div>
                        {plotType === 'barplot' && (
                            <>
                                <div className="u-mb-3">
                                    <Select
                                        label="Group by:"
                                        multiple
                                        className="ui-multiselect"
                                        containerClassName="u-m-0"
                                        value={Array.isArray(plotParams.groupby) ? plotParams.groupby : (plotParams.groupby ? [plotParams.groupby] : []) as any}
                                        onChange={(e) => {
                                            const selectedOptions = Array.from(e.target.selectedOptions, option => option.value)
                                            setPlotParams({ ...plotParams, groupby: selectedOptions })
                                        }}
                                    >
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                    <small>Ctrl/Cmd + Click for multiple</small>
                                </div>
                                <div className="u-mb-3">
                                    <Select
                                        label="Color by (Hue):"
                                        containerClassName="u-m-0"
                                        value={plotParams.hue || ''}
                                        onChange={(e) => setPlotParams({ ...plotParams, hue: e.target.value === '' ? undefined : e.target.value })}
                                    >
                                        <option value="">None</option>
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                </div>
                            </>
                        )}
                        {plotType === 'comparison_dotplot' && (
                            <>
                                <div className="u-mb-3">
                                    <Select
                                        label="Group by 1:"
                                        value={plotParams.groupby || ''}
                                        onChange={(e) => setPlotParams({ ...plotParams, groupby: e.target.value })}
                                        containerClassName="u-m-0"
                                    >
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                </div>
                                <div className="u-mb-3">
                                    <Select
                                        label="Group by 2:"
                                        value={plotParams.groupby2 || ''}
                                        onChange={(e) => setPlotParams({ ...plotParams, groupby2: e.target.value })}
                                        containerClassName="u-m-0"
                                    >
                                        <option value="">-- Choose Category --</option>
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                </div>
                                <div className="u-mb-4">
                                    <label>Gene:</label>
                                    <GeneSearchInput
                                        value={plotParams.genes || ''}
                                        onChange={(val) => setPlotParams({ ...plotParams, genes: val })}
                                        isMulti={false}
                                        placeholder="e.g., IL7R"
                                    />
                                </div>
                            </>
                        )}
                        {plotType === 'gene_barplot' && (
                            <>
                                <div className="u-mb-3">
                                    <Select
                                        label="Group by:"
                                        value={plotParams.groupby || ''}
                                        onChange={(e) => setPlotParams({ ...plotParams, groupby: e.target.value })}
                                        containerClassName="u-m-0"
                                    >
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                </div>
                                <div className="u-mb-3">
                                    <Select
                                        label="Hue (2nd group):"
                                        value={plotParams.hue || ''}
                                        onChange={(e) => setPlotParams({ ...plotParams, hue: e.target.value === '' ? undefined : e.target.value })}
                                        containerClassName="u-m-0"
                                    >
                                        <option value="">None</option>
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                </div>
                                <div className="u-mb-3">
                                    <label>Genes:</label>
                                    <GeneSearchInput
                                        value={plotParams.genes || ''}
                                        onChange={(val) => setPlotParams({ ...plotParams, genes: val })}
                                        isMulti={true}
                                        placeholder="e.g., IL7R, CD3D, MS4A1"
                                    />
                                </div>
                                <div className="u-mb-3">
                                    <Toggle
                                        label="Display mode"
                                        checked={geneBarLoopMode}
                                        onChange={(e) => setGeneBarLoopMode(e.target.checked)}
                                        falseLabel="Combined"
                                        trueLabel="Loop"
                                        description="Loop mode: one gene per chart, shared style across genes."
                                        equalWidth={true}
                                        containerClassName="u-m-0"
                                    />
                                </div>
                            </>
                        )}
                        {(plotType === 'dotplot' || plotType === 'violin') && (
                            <>
                                <div className="u-mb-3">
                                    <Select
                                        label="Group by:"
                                        value={plotParams.groupby || ''}
                                        onChange={(e) => setPlotParams({ ...plotParams, groupby: e.target.value })}
                                        containerClassName="u-m-0"
                                    >
                                        {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                    </Select>
                                </div>
                                <div className="u-mb-3">
                                    <label>Genes:</label>
                                    <GeneSearchInput
                                        value={plotParams.genes || ''}
                                        onChange={(val) => setPlotParams({ ...plotParams, genes: val })}
                                        isMulti={plotType === 'dotplot'}
                                        placeholder={plotType === 'dotplot' ? 'e.g., IL7R, CD4, CD8A' : 'e.g., CD4'}
                                    />
                                </div>
                            </>
                        )}
                        <Button block onClick={handleGeneratePlot}>Generate Plot</Button>
                    </div>
                </div>
                {hasSpatialCoords && (
                    <div className={`ui-accordion__section ${openSection === 'spatial' ? 'open' : ''}`}>
                        <Button variant="secondary" className="ui-accordion__header" onClick={() => toggleSection('spatial')}>
                            <span>Spatial Analysis</span>
                            <span className="ui-accordion__icon">▾</span>
                        </Button>
                        <div className="ui-accordion__content">
                            <h4 className="u-h4 u-mt-0 u-mb-2">Spatial Proximity</h4>
                            <div className="u-mb-2">
                                <Select
                                    label="Cell label column:"
                                    value={proximityCellLabelColumn}
                                    onChange={(e) => setProximityCellLabelColumn(e.target.value)}
                                    containerClassName="u-m-0"
                                >
                                    {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                </Select>
                            </div>
                            <div className="u-mb-2">
                                <Select
                                    label="Group by (optional):"
                                    value={proximityGroupByColumn}
                                    onChange={(e) => setProximityGroupByColumn(e.target.value)}
                                    containerClassName="u-m-0"
                                >
                                    <option value="">None (global)</option>
                                    {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                                </Select>
                            </div>
                            <div className="u-mb-2">
                                <Select
                                    label="Neighbor mode:"
                                    value={proximityNeighborMode}
                                    onChange={(e) => setProximityNeighborMode(e.target.value as 'knn' | 'radius' | 'both')}
                                    containerClassName="u-m-0"
                                >
                                    <option value="both">Both (KNN + Radius)</option>
                                    <option value="knn">KNN</option>
                                    <option value="radius">Radius</option>
                                </Select>
                            </div>
                            <div className="u-grid-2 u-gap-2 u-mb-2">
                                <Input
                                    label="K:"
                                    type="number"
                                    min={1}
                                    max={50}
                                    value={proximityK}
                                    onChange={(e) => setProximityK(Math.max(1, Math.min(50, Number(e.target.value || 6))))}
                                    containerClassName="u-m-0"
                                />
                                <Input
                                    label="Radius:"
                                    type="number"
                                    min={0}
                                    step="0.1"
                                    value={proximityRadius}
                                    onChange={(e) => setProximityRadius(e.target.value)}
                                    placeholder="auto"
                                    containerClassName="u-m-0"
                                />
                            </div>
                            <div className="u-mb-2">
                                <label className="u-mb-1">Metrics:</label>
                                <div className="u-flex u-flex-col u-gap-2">
                                    <Toggle
                                        checked={proximityMetricNnFreq}
                                        onChange={(e) => setProximityMetricNnFreq(e.target.checked)}
                                        falseLabel="Off"
                                        trueLabel="NN Frequency"
                                        equalWidth={true}
                                    />
                                    <Toggle
                                        checked={proximityMetricMeanDist}
                                        onChange={(e) => setProximityMetricMeanDist(e.target.checked)}
                                        falseLabel="Off"
                                        trueLabel="Mean NN Distance"
                                        equalWidth={true}
                                    />
                                    <Toggle
                                        checked={proximityMetricEnrichment}
                                        onChange={(e) => setProximityMetricEnrichment(e.target.checked)}
                                        falseLabel="Off"
                                        trueLabel="Enrichment"
                                        equalWidth={true}
                                    />
                                </div>
                            </div>
                            <div className="u-mb-1">
                                <label className="u-mb-1">Edge mode:</label>
                            </div>
                            <div className="u-flex u-gap-4 u-mb-3">
                                <Toggle
                                    checked={proximityIncludeDirected}
                                    onChange={(e) => setProximityIncludeDirected(e.target.checked)}
                                    falseLabel="Off"
                                    trueLabel="Directed"
                                    equalWidth={true}
                                />
                                <Toggle
                                    checked={proximityIncludeUndirected}
                                    onChange={(e) => setProximityIncludeUndirected(e.target.checked)}
                                    falseLabel="Off"
                                    trueLabel="Undirected"
                                    equalWidth={true}
                                />
                            </div>
                            <div className="u-grid-2 u-gap-2 u-mb-2">
                                <Input
                                    label="Min cells/type:"
                                    type="number"
                                    min={1}
                                    max={100000}
                                    value={proximityMinCellsPerType}
                                    onChange={(e) => setProximityMinCellsPerType(Math.max(1, Number(e.target.value || 20)))}
                                    containerClassName="u-m-0"
                                />
                                <Input
                                    label="Top pairs:"
                                    type="number"
                                    min={1}
                                    max={500}
                                    value={proximityTopNPairs}
                                    onChange={(e) => setProximityTopNPairs(Math.max(1, Math.min(500, Number(e.target.value || 500))))}
                                    containerClassName="u-m-0"
                                />
                            </div>
                            <Button
                                size="sm"
                                block
                                onClick={handleRunSpatialProximity}
                                isLoading={proximityLoading}
                            >
                                Run Spatial Proximity
                            </Button>
                            {deError && <div className="u-text-caption u-text-danger u-mt-2">{deError}</div>}
                            {deStatus && <div className="u-text-xs u-text-muted u-mt-2">{deStatus}</div>}
                        </div>
                    </div>
                )}
                <div className={`ui-accordion__section ${openSection === 'subset' ? 'open' : ''}`}>
                    <Button variant="secondary" className="ui-accordion__header" onClick={() => toggleSection('subset')}>
                        <span>Cohort & Subsetting</span>
                        <span className="ui-accordion__icon">▾</span>
                    </Button>
                    <div className="ui-accordion__content">
                        <Button
                            variant="secondary"
                            size="sm"
                            block
                            onClick={() => {
                                setSubsetName('')
                                setIsSubsetModalOpen(true)
                            }}
                        >
                            Create Sub-project from Selection
                        </Button>
                        <Button
                            variant="secondary"
                            size="sm"
                            block
                            className="u-mt-2"
                            onClick={handleCreateBackup}
                            isLoading={isCreatingSubset}
                        >
                            Create Backup
                        </Button>
                    </div>
                </div>
                <div className={`ui-accordion__section ${openSection === 'de' ? 'open' : ''}`}>
                    <Button variant="secondary" className="ui-accordion__header" onClick={() => toggleSection('de')}>
                        <span>Differential Expression</span>
                        <span className="ui-accordion__icon">▾</span>
                    </Button>
                    <div className="ui-accordion__content">
                        <div className="u-mb-2">
                            <Select
                                label="Subset By (A):"
                                value={deSubsetColumn}
                                onChange={(e) => setDeSubsetColumn(e.target.value)}
                                containerClassName="u-m-0"
                            >
                                {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                            </Select>
                        </div>
                        <div className="u-mb-2">
                            <Select
                                label="A Groups (select some or all):"
                                multiple
                                className="ui-multiselect"
                                value={deSubsetValues as any}
                                onChange={(e) => {
                                    const vals = Array.from(e.target.selectedOptions, option => option.value)
                                    setDeSubsetValues(vals)
                                }}
                                containerClassName="u-m-0"
                            >
                                {deSubsetOptions.map(v => <option key={v} value={v}>{v}</option>)}
                            </Select>
                            <small>Ctrl/Cmd + Click for multiple</small>
                        </div>
                        <div className="u-mb-2">
                            <Toggle
                                label="Execution mode"
                                checked={deLoopSubsetGroups}
                                onChange={(e) => setDeLoopSubsetGroups(e.target.checked)}
                                falseLabel="Combined"
                                trueLabel="Loop A Groups"
                                equalWidth={true}
                                containerClassName="u-m-0"
                            />
                        </div>
                        <div className="u-mb-2">
                            <Select
                                label="DE Group By (B):"
                                value={deGroupByColumn}
                                onChange={(e) => setDeGroupByColumn(e.target.value)}
                                containerClassName="u-m-0"
                            >
                                {columnNames.map(col => <option key={col} value={col}>{col}</option>)}
                            </Select>
                        </div>
                        <div className="u-mb-2">
                            <Select
                                label="Group A:"
                                value={deGroupA}
                                onChange={(e) => setDeGroupA(e.target.value)}
                                containerClassName="u-m-0"
                            >
                                {deGroupOptions.map(v => <option key={v} value={v}>{v}</option>)}
                            </Select>
                        </div>
                        <div className="u-mb-2">
                            <Select
                                label="Group B (reference):"
                                value={deGroupB}
                                onChange={(e) => setDeGroupB(e.target.value)}
                                containerClassName="u-m-0"
                            >
                                <option value="rest">rest</option>
                                {deGroupOptions.map(v => <option key={v} value={v}>{v}</option>)}
                            </Select>
                        </div>
                        <div className="u-mb-3">
                            <Input
                                label="Top genes:"
                                type="number"
                                min={1}
                                max={200}
                                value={deTopN}
                                onChange={(e) => setDeTopN(Math.max(1, Math.min(200, Number(e.target.value || 20))))}
                                containerClassName="u-m-0"
                            />
                        </div>
                        <Button
                            block
                            className="ui-btn--primary-strong"
                            onClick={handleRunDifferential}
                            isLoading={deLoading}
                        >
                            Run DE
                        </Button>
                        <div className="ui-sidepanel-enrichment-section">
                            <Select
                                label="Enrichment gene set:"
                                value={enrichGeneSet}
                                onChange={(e) => setEnrichGeneSet(e.target.value)}
                                containerClassName="u-mb-2"
                            >
                                <option value="auto">Auto (GO + KEGG + Reactome)</option>
                                <option value="go_bp">GO Biological Process</option>
                                <option value="kegg">KEGG</option>
                                <option value="reactome">Reactome</option>
                            </Select>
                            <Select
                                label="Gene direction:"
                                value={enrichGeneDirection}
                                onChange={(e) => setEnrichGeneDirection(e.target.value as 'up' | 'down' | 'both')}
                                containerClassName="u-mb-2"
                            >
                                <option value="both">Both</option>
                                <option value="up">Upregulated only</option>
                                <option value="down">Downregulated only</option>
                            </Select>
                            <div className="u-grid-2 u-gap-2 u-mt-2">
                                <Input
                                    label="Top genes:"
                                    type="number"
                                    min={1}
                                    max={500}
                                    value={enrichTopGenes}
                                    onChange={(e) => setEnrichTopGenes(Math.max(1, Math.min(500, Number(e.target.value || 200))))}
                                    containerClassName="u-m-0"
                                />
                                <Input
                                    label="Top terms:"
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={enrichTopTerms}
                                    onChange={(e) => setEnrichTopTerms(Math.max(1, Math.min(100, Number(e.target.value || 15))))}
                                    containerClassName="u-m-0"
                                />
                            </div>
                            <div className="u-grid-2 u-gap-2 u-mt-2">
                                <Input
                                    label="Adj.P cutoff:"
                                    type="number"
                                    min={0}
                                    max={1}
                                    step="0.001"
                                    value={enrichAdjP}
                                    onChange={(e) => setEnrichAdjP(Math.max(0, Math.min(1, Number(e.target.value || 0.05))))}
                                    containerClassName="u-m-0"
                                />
                                <Input
                                    label="Min genes:"
                                    type="number"
                                    min={2}
                                    max={100}
                                    value={enrichMinGenes}
                                    onChange={(e) => setEnrichMinGenes(Math.max(2, Math.min(100, Number(e.target.value || 5))))}
                                    containerClassName="u-m-0"
                                />
                            </div>
                            <Button
                                size="sm"
                                block
                                className="u-mt-2"
                                onClick={handleRunEnrichment}
                                isLoading={enrichLoading}
                                disabled={deLoading}
                            >
                                Run Enrichment
                            </Button>
                        </div>
                        {deError && <div className="u-text-caption u-text-danger u-mt-2">{deError}</div>}
                        {deStatus && <div className="u-text-xs u-text-muted u-mt-2">{deStatus}</div>}
                    </div>
                </div>
                <div className={`ui-accordion__section ${openSection === 'export' ? 'open' : ''}`}>
                    <Button variant="secondary" className="ui-accordion__header" onClick={() => toggleSection('export')}>
                        <span>Export</span>
                        <span className="ui-accordion__icon">▾</span>
                    </Button>
                    <div className="ui-accordion__content">
                        <Button variant="secondary" size="sm" block className="u-mb-2">Export Results (.h5ad)</Button>
                        <Button variant="secondary" size="sm" block className="u-mb-2">Export Tables (.csv)</Button>
                        <Button variant="secondary" size="sm" block>Generate Report</Button>
                    </div>
                </div>
            </div>
            {isSubsetModalOpen && (
                <div className="ui-sidepanel-modal-overlay">
                    <div className="ui-card ui-modal-card">
                        <h3 className="u-mt-0">Create Subset Project</h3>
                        <p className="u-text-body u-text-muted">
                            Create a new project containing only the currently filtered cells (selected).
                        </p>
                        <Input
                            label="New Project Name"
                            value={subsetName}
                            onChange={e => setSubsetName(e.target.value)}
                            placeholder="e.g. T-Cells Subset"
                            autoFocus
                        />
                        <div className="u-flex-gap-4 u-justify-end u-mt-6">
                            <Button variant="secondary" onClick={() => setIsSubsetModalOpen(false)} disabled={isCreatingSubset}>Cancel</Button>
                            <Button onClick={handleCreateSubset} isLoading={isCreatingSubset} disabled={!subsetName.trim()}>
                                Create Project
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    )
}
