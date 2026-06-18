import { useState, useEffect, useRef } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import Plot from '../../Plots/UMAPPlot'
import { Toggle } from '../../ui/Toggle'
import { Input } from '../../ui/Input'
import { Select } from '../../ui/Select'
import { Button } from '../../ui/Button'
export default function QCStep(props: { onNext: () => void }) {
  const navigate = useNavigate()
  const { currentProject, runAnalysisStep, getPlotData, checkData, getSpeciesMarkers, previewGeneRegex, isLoading } = useProjectStore()
  const [qcPlot, setQcPlot] = useState<any>(null)
  const [scatterPlot, setScatterPlot] = useState<any>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [regexPreviewLoading, setRegexPreviewLoading] = useState(false)
  const [regexPreviewError, setRegexPreviewError] = useState<string | null>(null)
  const [regexPreview, setRegexPreview] = useState<{ matched_count: number; kept_count: number; total_genes: number; genes: string[] } | null>(null)
  const [params, setParams] = useState({
    min_cells: 3,
    min_genes: 200,
    mt_prefix: 'MT-',
    max_genes: 2500,
    max_mt_percent: 5,
    gene_regex: '',
    gene_regex_mode: 'exclude',
    gene_regex_ignore_case: true
  })
  const didAutoSetMtPrefix = useRef(false)
  useEffect(() => {
    setQcPlot(null)
    setScatterPlot(null)
    didAutoSetMtPrefix.current = false
  }, [currentProject?.id])
  useEffect(() => {
    const qcHistory = currentProject?.analysis_history?.find((h: any) => h.step === 'qc')
    if (qcHistory?.params) {
      setParams(prev => ({ ...prev, ...qcHistory.params }))
    }
  }, [currentProject?.id, currentProject?.analysis_history])
  useEffect(() => {
    const autoSetMtPrefix = async () => {
      if (!currentProject?.id) return
      if (didAutoSetMtPrefix.current) return
      // Only auto-set when still using the default value
      if (params.mt_prefix !== 'MT-') return
      try {
        const species = await getSpeciesMarkers()
        if (species.species === 'mouse') {
          setParams(prev => ({ ...prev, mt_prefix: 'mt-' }))
        }
      } catch (e) {
        console.error('Failed to auto-detect species for mt_prefix:', e)
      } finally {
        didAutoSetMtPrefix.current = true
      }
    }
    autoSetMtPrefix()
  }, [currentProject?.id, params.mt_prefix, getSpeciesMarkers])
  useEffect(() => {
    if (currentProject?.id && currentProject?.status !== 'created') {
      loadPlots()
    }
  }, [currentProject?.id, currentProject?.status, params.mt_prefix])
  useEffect(() => {
    if (currentProject?.id) {
      checkData(currentProject.id)
    }
  }, [currentProject?.id])
  useEffect(() => {
    let cancelled = false
    const pattern = String(params.gene_regex || '').trim()
    if (!pattern || !currentProject?.id) {
      setRegexPreview(null)
      setRegexPreviewError(null)
      setRegexPreviewLoading(false)
      return
    }
    const timer = setTimeout(async () => {
      try {
        setRegexPreviewLoading(true)
        setRegexPreviewError(null)
        const data = await previewGeneRegex(
          pattern,
          params.gene_regex_mode,
          Boolean(params.gene_regex_ignore_case),
          24
        )
        if (!cancelled) setRegexPreview(data)
      } catch (e) {
        if (!cancelled) {
          setRegexPreview(null)
          setRegexPreviewError((e as Error)?.message || 'Failed to preview regex')
        }
      } finally {
        if (!cancelled) setRegexPreviewLoading(false)
      }
    }, 300)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [
    currentProject?.id,
    params.gene_regex,
    params.gene_regex_mode,
    params.gene_regex_ignore_case,
    previewGeneRegex,
  ])
  useEffect(() => {
    // If status is qc or later, default to showing results (not editing)
    if (currentProject?.status !== 'created' && currentProject?.status !== 'uploaded') {
      setIsEditing(false)
    } else if (currentProject?.status === 'uploaded') {
      setIsEditing(true) // Default to editing/param view if just uploaded
    }
  }, [currentProject?.status])
  const loadPlots = async () => {
    try {
      const plotParams = { mt_prefix: params.mt_prefix }
      const qc = await getPlotData('qc_violin', plotParams)
      const scatter = await getPlotData('qc_scatter', plotParams)
      if (qc) setQcPlot(qc)
      if (scatter) setScatterPlot(scatter)
    } catch (e) {
      console.error('Error loading QC plots:', e)
    }
  }
  const handleRun = async () => {
    await runAnalysisStep('qc', { ...params, skip: false })
    setIsEditing(false)
  }
  const handleSkip = async () => {
    if (!confirm('Are you sure you want to skip filtering? All cells and genes will be kept.')) return
    await runAnalysisStep('qc', { ...params, skip: true })
    setIsEditing(false)
  }
  const metadataHistory = currentProject?.analysis_history?.find((h: any) => h.step === 'metadata')
  const hasMetadataHistory = Boolean(metadataHistory?.params)
  const handleRerunPreviousTwo = async () => {
    if (!metadataHistory?.params) {
      alert('No metadata mapping found in history. Cannot rerun upload + metadata.')
      return
    }
    if (!confirm('This will rerun from uploaded data, then reapply metadata mapping and QC. Continue?')) return
    await runAnalysisStep('metadata', { ...metadataHistory.params, force_from_raw: true })
    await runAnalysisStep('qc', { ...params, skip: false })
    setIsEditing(false)
  }
  const qcHistory = currentProject?.analysis_history?.find((h: any) => h.step === 'qc')
  const hasQcRun = Boolean(qcHistory?.params)
  const hasParamChangesSinceQc = (() => {
    if (!hasQcRun) return false
    const prev = qcHistory?.params || {}
    const keys = [
      'min_cells',
      'min_genes',
      'mt_prefix',
      'max_genes',
      'max_mt_percent',
      'gene_regex',
      'gene_regex_mode',
      'gene_regex_ignore_case',
    ]
    return keys.some((k) => JSON.stringify((params as any)?.[k]) !== JSON.stringify((prev as any)?.[k]))
  })()
  const showResultsHeader = (currentProject?.status === 'qc' ||
    currentProject?.status === 'normalized' ||
    currentProject?.status === 'pca' ||
    currentProject?.status === 'neighbors' ||
    currentProject?.status === 'umap' ||
    currentProject?.status === 'completed') && !isEditing
  const showRerunPreviousTwo = hasQcRun
  const canRerunPreviousTwo = hasQcRun && hasParamChangesSinceQc && hasMetadataHistory && !isLoading
  if (showResultsHeader) {
    return (
      <div className="ui-fade-in">
        <div className="ui-card">
          <div className="ui-card__header-row">
            <h4 className="u-success-title">
              <span className="u-checkmark">✓</span> Quality Control Results
            </h4>
            <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>
              Edit Parameters
            </Button>
          </div>
          <div className="u-grid-2 u-gap-8 u-mb-8">
            <div className="plot-container-mini">
              {qcPlot ? <Plot data={qcPlot.data} layout={qcPlot.layout} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading...</div>}
            </div>
            <div className="plot-container-mini">
              {scatterPlot ? <Plot data={scatterPlot.data} layout={scatterPlot.layout} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading...</div>}
            </div>
          </div>
          <div className="ui-metric-panel u-grid-autofit-160 u-gap-6">
            <div className="data-item-simple">
              <label className="u-metric-label">Cells Remaining</label>
              <div className="u-metric-value">{currentProject.n_cells?.toLocaleString() || '--'}</div>
            </div>
            <div className="data-item-simple">
              <label className="u-metric-label">Genes Remaining</label>
              <div className="u-metric-value">{currentProject.n_genes?.toLocaleString() || '--'}</div>
            </div>
          </div>
          <div className="u-flex-gap-4">
            <Button onClick={props.onNext} className="u-flex-1">
              Next Step: Normalization
            </Button>
            {showRerunPreviousTwo && (
              <Button
                variant="secondary"
                onClick={handleRerunPreviousTwo}
                disabled={!canRerunPreviousTwo}
                title={
                  !hasMetadataHistory
                    ? 'Metadata mapping history not found'
                    : !hasParamChangesSinceQc
                      ? 'Change QC parameters first'
                      : undefined
                }
              >
                Redo Upload + Metadata
              </Button>
            )}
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
          Quality Control Parameters
        </h4>
        <div className="u-grid-2 u-gap-8 u-mb-8">
          <div className="plot-container-mini">
            {qcPlot ? <Plot data={qcPlot.data} layout={{ ...qcPlot.layout, height: undefined, autosize: true }} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading...</div>}
          </div>
          <div className="plot-container-mini">
            {scatterPlot ? <Plot data={scatterPlot.data} layout={{ ...scatterPlot.layout, height: undefined, autosize: true }} useResizeHandler={true} className="u-full-size" /> : <div className="spinner-container">Loading...</div>}
          </div>
        </div>
        <div className="u-grid-autofit-200 u-gap-6 u-mb-8">
          <Input
            label="Min cells per gene"
            type="number"
            value={params.min_cells}
            onChange={(e) => setParams({ ...params, min_cells: parseInt(e.target.value) })}
          />
          <Input
            label="Min genes per cell"
            type="number"
            value={params.min_genes}
            onChange={(e) => setParams({ ...params, min_genes: parseInt(e.target.value) })}
          />
          <Input
            label="Max genes per cell"
            type="number"
            value={params.max_genes}
            onChange={(e) => setParams({ ...params, max_genes: parseInt(e.target.value) })}
          />
          <Input
            label="Max mitochondrial %"
            type="number"
            value={params.max_mt_percent}
            onChange={(e) => setParams({ ...params, max_mt_percent: parseInt(e.target.value) })}
          />
          <Input
            label="Mitochondrial prefix"
            type="text"
            value={params.mt_prefix}
            onChange={(e) => setParams({ ...params, mt_prefix: e.target.value })}
          />
          <div>
            <Input
              label="Gene regex"
              type="text"
              value={params.gene_regex}
              onChange={(e) => setParams({ ...params, gene_regex: e.target.value })}
              placeholder="e.g. ^MT-|^RPL|^RPS"
            />
            {regexPreviewLoading && <small className="u-text-muted">Previewing genes...</small>}
            {regexPreviewError && <small className="u-text-danger">{regexPreviewError}</small>}
            {regexPreview && !regexPreviewLoading && !regexPreviewError && (
              <div className="ui-card--base u-p-2 u-mt-2">
                <div className={regexPreview.genes.length > 0 ? 'u-flex u-flex-wrap u-gap-2 u-mb-2' : 'u-flex u-flex-wrap u-gap-2 u-mb-0'}>
                  <span
                    className="ui-tag ui-tag--compact u-bg-info-soft u-text-info"
                  >
                    Matched {regexPreview.matched_count}/{regexPreview.total_genes}
                  </span>
                  <span
                    className="ui-tag ui-tag--compact u-bg-success-soft u-text-success"
                  >
                    Kept {regexPreview.kept_count}
                  </span>
                </div>
                {regexPreview.genes.length > 0 && (
                  <div className="ui-tag-list">
                    {regexPreview.genes.map((g) => (
                      <span
                        key={g}
                        className="ui-tag ui-tag--soft"
                      >
                        {g}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <Select
            label="Gene regex mode"
            value={params.gene_regex_mode}
            onChange={(e) => setParams({ ...params, gene_regex_mode: e.target.value })}
          >
            <option value="exclude">Exclude matched genes</option>
            <option value="include">Keep matched genes only</option>
          </Select>
          <Toggle
            label="Regex options"
            checked={params.gene_regex_ignore_case}
            onChange={(e) => setParams({ ...params, gene_regex_ignore_case: e.target.checked })}
            falseLabel="Case sensitive"
            trueLabel="Ignore case"
          />
        </div>
        <div className="u-flex-gap-4">
          <Button onClick={handleRun} disabled={isLoading} className="u-flex-1" isLoading={isLoading}>
            Apply Filters
          </Button>
          {showRerunPreviousTwo && (
            <Button
              variant="secondary"
              className="u-flex-1"
              onClick={handleRerunPreviousTwo}
              disabled={!canRerunPreviousTwo}
              title={
                !hasMetadataHistory
                  ? 'Metadata mapping history not found'
                  : !hasParamChangesSinceQc
                    ? 'Change QC parameters first'
                    : undefined
              }
            >
              Redo Upload + Metadata
            </Button>
          )}
          <Button variant="secondary" className="u-flex-1" onClick={handleSkip} disabled={isLoading}>
            Skip Filtering
          </Button>
          {isEditing && (
            <Button variant="secondary" onClick={() => setIsEditing(false)}>
              Cancel
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
