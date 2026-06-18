import { useEffect, useMemo, useState } from 'react'
import Plot from '../Plots/UMAPPlot'
import type { PlotSessionOverride, ProjectDisplayConfig, SecondaryContent } from '../../types'
import { useProjectStore } from '../../stores/projectStore'
import { Input } from '../ui/Input'
import { ListItem, ListContainer } from '../ui/ListItem'
import { Select } from '../ui/Select'
import { Button } from '../ui/Button'
import { Toggle } from '../ui/Toggle'
import { Table, TableHead, TableBody, TableRow, TableHeadCell, TableCell, TableWrap } from '../ui/Table'
interface BottomPlotPanelProps {
  secondaryContent: SecondaryContent | null
}
type ResultTab = 'viz' | 'table'
const DEFAULT_DISPLAY_CONFIG: ProjectDisplayConfig = {
  base_palette: { categorical: {}, continuous: {} },
}
const EMPTY_OVERRIDE: PlotSessionOverride = {}
const formatNum = (v: any) => {
  if (v === null || v === undefined || v === '') return ''
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  if (Math.abs(n) >= 1000 || Math.abs(n) < 0.001) return n.toExponential(2)
  return n.toFixed(4)
}
const deepClone = <T,>(value: T): T => JSON.parse(JSON.stringify(value))
const uniqueStrings = (values: any[]) => {
  const out: string[] = []
  const seen = new Set<string>()
  values.forEach((v) => {
    if (typeof v !== 'string' || !v.trim()) return
    if (!seen.has(v)) {
      seen.add(v)
      out.push(v)
    }
  })
  return out
}
const toCsv = (columns: { key: string; label: string }[], rows: Record<string, any>[]) => {
  const keys = columns.map((c) => c.key)
  const header = columns.map((c) => c.label)
  const lines = [header.join(',')]
  rows.forEach((row) => {
    const line = keys.map((k) => {
      const v = row?.[k]
      const text = v === null || v === undefined ? '' : String(v)
      return `"${text.replace(/"/g, '""')}"`
    }).join(',')
    lines.push(line)
  })
  return lines.join('\n')
}
const downloadCsv = (filename: string, content: string) => {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
const parseNumberOrNull = (value: string) => {
  if (!String(value || '').trim()) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
const arraysEqual = (a: string[], b: string[]) => (
  a.length === b.length && a.every((v, i) => v === b[i]))
const overridesEqual = (a: PlotSessionOverride, b: PlotSessionOverride) => (
  JSON.stringify(a || {}) === JSON.stringify(b || {}))
const applyFigureStyle = (
  rawPlot: { data: any[]; layout: any } | undefined,
  styleContext: any,
  baseConfig: ProjectDisplayConfig,
  override: PlotSessionOverride,) => {
  if (!rawPlot) return null
  const data = deepClone(rawPlot.data || [])
  const layout = deepClone(rawPlot.layout || {})
  const categoricalColumn = String(styleContext?.categorical_column || '')
  const continuousFeature = String(styleContext?.continuous_feature || '')
  const baseCategorical = (categoricalColumn && baseConfig?.base_palette?.categorical?.[categoricalColumn]) || {}
  const mergedCategorical = {
    ...baseCategorical,
    ...(override?.categorical_colors || {}),
  }
  data.forEach((trace: any) => {
    const traceName = String(trace?.name || '')
    const color = mergedCategorical[traceName]
    if (color) {
      if (trace?.marker && typeof trace.marker === 'object') trace.marker.color = color
      if (trace?.line && typeof trace.line === 'object') trace.line.color = color
      if (typeof trace?.fillcolor === 'string') trace.fillcolor = color
    }
  })
  const baseContinuous = continuousFeature ? (baseConfig?.base_palette?.continuous?.[continuousFeature] || {}) : {}
  const mergedContinuous = {
    colorscale: baseContinuous?.scale,
    reverse: baseContinuous?.reverse,
    ...(override?.continuous || {}),
  }
  data.forEach((trace: any) => {
    if (!trace?.marker || typeof trace.marker !== 'object') return
    const marker = trace.marker
    const hasNumericArray = Array.isArray(marker.color) && marker.color.some((v: any) => Number.isFinite(Number(v)))
    if (!marker.colorscale && !hasNumericArray) return
    if (mergedContinuous.colorscale) marker.colorscale = mergedContinuous.colorscale
    if (typeof mergedContinuous.reverse === 'boolean') marker.reversescale = mergedContinuous.reverse
    if (mergedContinuous.cmin !== null && mergedContinuous.cmin !== undefined) marker.cmin = mergedContinuous.cmin
    else delete marker.cmin
    if (mergedContinuous.cmax !== null && mergedContinuous.cmax !== undefined) marker.cmax = mergedContinuous.cmax
    else delete marker.cmax
  })
  const borderColor = String(override?.bar_border?.color || '').trim()
  const borderWidth = Number(override?.bar_border?.width)
  const hasBorderColor = borderColor.length > 0
  const hasBorderWidth = Number.isFinite(borderWidth) && borderWidth >= 0
  if (hasBorderColor || hasBorderWidth) {
    data.forEach((trace: any) => {
      if (String(trace?.type || '') !== 'bar') return
      trace.marker = (trace?.marker && typeof trace.marker === 'object') ? trace.marker : {}
      trace.marker.line = (trace?.marker?.line && typeof trace.marker.line === 'object') ? trace.marker.line : {}
      if (hasBorderColor) trace.marker.line.color = borderColor
      if (hasBorderWidth) trace.marker.line.width = borderWidth
    })
  }
  const xOrder = override?.order?.x || []
  const yOrder = override?.order?.y || []
  const hueOrder = override?.order?.hue || []
  if (xOrder.length > 0) {
    layout.xaxis = layout.xaxis || {}
    layout.xaxis.categoryorder = 'array'
    layout.xaxis.categoryarray = xOrder
  }
  if (yOrder.length > 0) {
    layout.yaxis = layout.yaxis || {}
    layout.yaxis.categoryorder = 'array'
    layout.yaxis.categoryarray = yOrder
  }
  if (hueOrder.length > 0) {
    const rank = new Map<string, number>()
    hueOrder.forEach((name, idx) => rank.set(String(name), idx))
    const decorated = data.map((trace: any, idx: number) => ({ trace, idx }))
    decorated.sort((a, b) => {
      const aName = String(a.trace?.name || '')
      const bName = String(b.trace?.name || '')
      const aRank = rank.has(aName) ? Number(rank.get(aName)) : Number.MAX_SAFE_INTEGER
      const bRank = rank.has(bName) ? Number(rank.get(bName)) : Number.MAX_SAFE_INTEGER
      if (aRank !== bRank) return aRank - bRank
      return a.idx - b.idx
    })
    decorated.forEach((item, idx) => {
      data[idx] = item.trace
    })
  }
  return { data, layout }
}
const moveItem = (arr: string[], index: number, dir: -1 | 1) => {
  const nextIndex = index + dir
  if (nextIndex < 0 || nextIndex >= arr.length) return arr
  const clone = [...arr]
  const [item] = clone.splice(index, 1)
  clone.splice(nextIndex, 0, item)
  return clone
}
export default function BottomPlotPanel({ secondaryContent }: BottomPlotPanelProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('viz')
  const [tableTopN, setTableTopN] = useState(20)
  const [selectedGroup, setSelectedGroup] = useState('')
  const [styleDraft, setStyleDraft] = useState<PlotSessionOverride>({})
  const [orderAxis, setOrderAxis] = useState<'x' | 'y' | 'hue'>('x')
  const [xOrderDraft, setXOrderDraft] = useState<string[]>([])
  const [yOrderDraft, setYOrderDraft] = useState<string[]>([])
  const [hueOrderDraft, setHueOrderDraft] = useState<string[]>([])
  const [styleOpen, setStyleOpen] = useState(true)
  const [plotWidth, setPlotWidth] = useState(800)
  const [plotHeight, setPlotHeight] = useState(520)
  const {
    displayConfigByProject,
    sessionOverridesByPlotKey,
    getProjectDisplayConfig,
    setPlotSessionOverride,
    resetPlotSessionOverride,
    resetAllPlotSessionOverrides,
    saveProjectDisplayConfig,
  } = useProjectStore()
  const bundle = secondaryContent?.payload
  const columns = bundle?.table?.columns || []
  const rowsAll = bundle?.table?.rows_all || []
  const grouped = bundle?.viz?.mode === 'grouped'
  const groupedPlots = bundle?.viz?.groupedPlots || {}
  const groupKeys = Object.keys(groupedPlots)
  useEffect(() => {
    setActiveTab('viz')
    setTableTopN(Math.max(1, Number(bundle?.table?.top_n || 20)))
    setStyleOpen(true)
    setPlotWidth(800)
    setPlotHeight(520)
    if (bundle?.viz?.defaultGroup) setSelectedGroup(bundle.viz.defaultGroup)
    else if (groupKeys.length > 0) setSelectedGroup(groupKeys[0])
    else setSelectedGroup('')
  }, [bundle?.style_context?.plot_key, bundle?.title, bundle?.kind, groupKeys.join('|')])
  const rowsTop = useMemo(() => rowsAll.slice(0, Math.max(1, tableTopN)), [rowsAll, tableTopN])
  const vizPlot = grouped
    ? (groupedPlots[selectedGroup] || groupedPlots[groupKeys[0]])
    : bundle?.viz?.plot
  const styleContext = bundle?.style_context
  const projectId = styleContext?.project_id
  const basePlotKey = styleContext?.plot_key || ''
  const shareStyleAcrossGroups = Boolean(styleContext?.shared_across_groups)
  const effectivePlotKey = grouped && !shareStyleAcrossGroups
    ? `${basePlotKey}:group-${selectedGroup || groupKeys[0] || 'default'}`
    : basePlotKey
  useEffect(() => {
    if (projectId) getProjectDisplayConfig(projectId).catch(() => undefined)
  }, [projectId])
  const baseDisplayConfig = (projectId && displayConfigByProject[projectId]) || DEFAULT_DISPLAY_CONFIG
  const storedOverride = sessionOverridesByPlotKey[effectivePlotKey] ?? EMPTY_OVERRIDE
  useEffect(() => {
    setStyleDraft((prev) => (overridesEqual(prev, storedOverride) ? prev : storedOverride))
  }, [effectivePlotKey, storedOverride])
  useEffect(() => {
    if (!vizPlot) return
    const currentX = uniqueStrings((vizPlot.data || []).flatMap((t: any) => Array.isArray(t?.x) ? t.x : []))
    const currentY = uniqueStrings((vizPlot.data || []).flatMap((t: any) => Array.isArray(t?.y) ? t.y : []))
    const currentHue = uniqueStrings((vizPlot.data || []).map((t: any) => t?.name))
      .filter((n) => n && n !== 'Filtered out')
    const nextX = (storedOverride?.order?.x && storedOverride.order.x.length > 0) ? storedOverride.order.x : currentX
    const nextY = (storedOverride?.order?.y && storedOverride.order.y.length > 0) ? storedOverride.order.y : currentY
    const nextHue = (storedOverride?.order?.hue && storedOverride.order.hue.length > 0) ? storedOverride.order.hue : currentHue
    setXOrderDraft((prev) => (arraysEqual(prev, nextX) ? prev : nextX))
    setYOrderDraft((prev) => (arraysEqual(prev, nextY) ? prev : nextY))
    setHueOrderDraft((prev) => (arraysEqual(prev, nextHue) ? prev : nextHue))
  }, [effectivePlotKey, vizPlot])
  const styledPlot = useMemo(() => {
    const mergedDraft: PlotSessionOverride = {
      ...styleDraft,
      order: {
        ...(styleDraft.order || {}),
        x: xOrderDraft,
        y: yOrderDraft,
        hue: hueOrderDraft,
      },
    }
    return applyFigureStyle(vizPlot, styleContext, baseDisplayConfig, mergedDraft)
  }, [vizPlot, styleContext, baseDisplayConfig, styleDraft, xOrderDraft, yOrderDraft, hueOrderDraft])
  const traceNames = useMemo(() => {
    if (!vizPlot) return []
    return uniqueStrings((vizPlot.data || []).map((t: any) => t?.name))
      .filter((n) => n && n !== 'Filtered out')
  }, [vizPlot])
  const categoricalColumn = String(styleContext?.categorical_column || '')
  const continuousFeature = String(styleContext?.continuous_feature || '')
  const baseCategorical = (categoricalColumn && baseDisplayConfig.base_palette.categorical[categoricalColumn]) || {}
  const colorValueOf = (name: string) => {
    const draft = styleDraft?.categorical_colors?.[name]
    if (draft) return draft
    if (baseCategorical?.[name]) return baseCategorical[name]
    const trace = (vizPlot?.data || []).find((t: any) => String(t?.name || '') === name)
    const markerColor = trace?.marker?.color
    return typeof markerColor === 'string' ? markerColor : '#4b5563'
  }
  const handleResetPlot = () => {
    resetPlotSessionOverride(effectivePlotKey)
    setStyleDraft({})
  }
  if (!secondaryContent || !bundle) {
    return (
      <div className="ui-results-panel ui-empty-state">
        Select parameters in the right panel and run an analysis
      </div>
    )
  }
  return (
    <div className="ui-results-panel u-p-4">
      <div>
        <h4 className="u-mt-0 u-mb-2">{bundle?.title || 'Analysis Results'}</h4>
        {bundle?.meta && (
          <div className="u-text-muted u-text-body-sm u-mb-3">{bundle.meta}</div>
        )}
        <div className="u-flex-between-center u-gap-2 u-mb-3">
          <span className="u-text-muted">View</span>
          <Toggle
            checked={activeTab === 'table'}
            onChange={(e) => setActiveTab(e.target.checked ? 'table' : 'viz')}
            falseLabel="Visualization"
            trueLabel="Data"
          />
        </div>
        {activeTab === 'viz' && (
          <div>
            {grouped && groupKeys.length > 0 && (
              <div className="u-mb-2">
                <Select
                  label={styleContext?.plot_type === 'gene_barplot' ? 'Gene:' : 'Group:'}
                  value={selectedGroup}
                  onChange={(e) => setSelectedGroup(e.target.value)}
                >
                  {groupKeys.map((g) => <option key={g} value={g}>{g}</option>)}
                </Select>
              </div>
            )}
            <div className="ui-dimension-grid">
              <Input
                label="Plot width (px)"
                type="number"
                max={4000}
                value={plotWidth}
                onChange={(e) => setPlotWidth(Math.max(1, Math.min(4000, Number(e.target.value || 800))))}
                containerClassName="u-mb-0"
              />
              <div className="u-flex u-items-end">
                <Button
                  variant="secondary"
                  className="u-p-1"
                  style={{ minWidth: '40px' }}
                  title="Swap width and height"
                  aria-label="Swap width and height"
                  onClick={() => {
                    const w = plotWidth
                    setPlotWidth(plotHeight)
                    setPlotHeight(w)
                  }}
                >
                  ↔
                </Button>
              </div>
              <Input
                label="Plot height (px)"
                type="number"
                max={4000}
                value={plotHeight}
                onChange={(e) => setPlotHeight(Math.max(1, Math.min(4000, Number(e.target.value || 520))))}
                containerClassName="u-mb-0"
              />
              <div className="u-flex u-items-end u-gap-2">
                <Button
                  variant="secondary"
                  onClick={() => { setPlotWidth(520); setPlotHeight(340) }}
                >
                  XS
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => { setPlotWidth(640); setPlotHeight(420) }}
                >
                  Small
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => { setPlotWidth(800); setPlotHeight(520) }}
                >
                  Medium
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => { setPlotWidth(1200); setPlotHeight(800) }}
                >
                  Large
                </Button>
              </div>
            </div>
            {styledPlot ? (
              <div className="ui-card--base u-overflow-auto u-p-1">
                <Plot
                  data={styledPlot.data || []}
                  layout={{
                    ...(styledPlot.layout || {}),
                    width: plotWidth,
                    height: plotHeight,
                    autosize: false,
                  }}
                  config={{ responsive: true, displayModeBar: true, displaylogo: false }}
                  style={{ width: `${plotWidth}px`, height: `${plotHeight}px` }}
                  useResizeHandler={false}
                />
              </div>
            ) : (
              <div className="u-text-muted">No visualization data.</div>
            )}
            <div className="ui-accordion u-mt-3">
              <div className={`ui-accordion__section ${styleOpen ? 'open' : ''}`}>
                <Button
                  variant="secondary"
                  size="sm"
                  className="ui-accordion__header"
                  onClick={() => setStyleOpen((prev) => !prev)}
                >
                  <span>Customize</span>
                  <span className="ui-accordion__icon">{styleOpen ? '▾' : '▸'}</span>
                </Button>
                {styleOpen && (
                  <div className="ui-accordion__content">
                    <div className="ui-note--info u-mb-3 u-text-caption">
                      Style override is frontend session only. Refresh restores project base style.
                    </div>
                    <div className="u-control-stack u-mb-3">
                      <div className="ui-card--white u-p-3">
                        <div className="ui-eyebrow u-mb-2">Order</div>
                        <div className="u-control-stack">
                          <div className="u-control-row">
                            <Select
                              label={<span className="u-mb-1 u-block">Axis</span>}
                              value={orderAxis}
                              onChange={(e) => setOrderAxis(e.target.value as 'x' | 'y' | 'hue')}
                            >
                              <option value="x">X axis</option>
                              <option value="y">Y axis</option>
                              <option value="hue">Hue (legend)</option>
                            </Select>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => (
                                orderAxis === 'x'
                                  ? setXOrderDraft([...xOrderDraft].sort())
                                  : orderAxis === 'y'
                                    ? setYOrderDraft([...yOrderDraft].sort())
                                    : setHueOrderDraft([...hueOrderDraft].sort())
                              )}
                            >
                              A to Z
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => (
                                orderAxis === 'x'
                                  ? setXOrderDraft([...xOrderDraft].sort().reverse())
                                  : orderAxis === 'y'
                                    ? setYOrderDraft([...yOrderDraft].sort().reverse())
                                    : setHueOrderDraft([...hueOrderDraft].sort().reverse())
                              )}
                            >
                              Z to A
                            </Button>
                          </div>
                          <ListContainer className="u-p-1">
                            {(orderAxis === 'x' ? xOrderDraft : orderAxis === 'y' ? yOrderDraft : hueOrderDraft).map((v, i) => (
                              <ListItem
                                key={`${orderAxis}-${v}`}
                                variant="orderable"
                                action={
                                  <div className="u-flex u-gap-2">
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      className="u-icon-btn"
                                      onClick={() => (
                                        orderAxis === 'x'
                                          ? setXOrderDraft((prev) => moveItem(prev, i, -1))
                                          : orderAxis === 'y'
                                            ? setYOrderDraft((prev) => moveItem(prev, i, -1))
                                            : setHueOrderDraft((prev) => moveItem(prev, i, -1))
                                      )}
                                    >
                                      ▲
                                    </Button>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      className="u-icon-btn"
                                      onClick={() => (
                                        orderAxis === 'x'
                                          ? setXOrderDraft((prev) => moveItem(prev, i, 1))
                                          : orderAxis === 'y'
                                            ? setYOrderDraft((prev) => moveItem(prev, i, 1))
                                            : setHueOrderDraft((prev) => moveItem(prev, i, 1))
                                      )}
                                    >
                                      ▼
                                    </Button>
                                  </div>
                                }
                              >
                                <span>{v}</span>
                              </ListItem>
                            ))}
                          </ListContainer>
                        </div>
                      </div>
                      <div className="ui-card--white u-p-3">
                        <div className="ui-eyebrow u-mb-2">Bar Border</div>
                        <div className="u-control-stack">
                          <div className="u-grid-4 u-gap-2">
                            <Input
                              label="Border color"
                              type="color"
                              fullWidth={false}
                              className="ui-color-input"
                              value={styleDraft?.bar_border?.color || '#1f2937'}
                              onChange={(e) => setStyleDraft((prev) => ({
                                ...prev,
                                bar_border: {
                                  ...(prev.bar_border || {}),
                                  color: e.target.value,
                                },
                              }))}
                              containerClassName="u-m-0"
                            />
                            <div>
                              <Input
                                label="Border width"
                                type="number"
                                min={0}
                                step={0.2}
                                value={styleDraft?.bar_border?.width ?? 1}
                                onChange={(e) => {
                                  const n = Number(e.target.value)
                                  setStyleDraft((prev) => ({
                                    ...prev,
                                    bar_border: {
                                      ...(prev.bar_border || {}),
                                      width: Number.isFinite(n) ? n : 0,
                                    },
                                  }))
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                      {traceNames.length > 0 && (
                        <div className="ui-card--white u-p-3">
                          <div className="ui-eyebrow u-mb-2">Categorical</div>
                          <div className="u-control-stack">
                            <div className="u-grid-autofit-160 u-gap-2">
                              {traceNames.map((name) => (
                                <div key={name} className="ui-option-item">
                                  <Input
                                    label={name}
                                    type="color"
                                    fullWidth={false}
                                    className="ui-color-input"
                                    value={colorValueOf(name)}
                                    onChange={(e) => {
                                      setStyleDraft((prev) => ({
                                        ...prev,
                                        categorical_colors: {
                                          ...(prev.categorical_colors || {}),
                                          [name]: e.target.value,
                                        },
                                      }))
                                    }}
                                    containerClassName="u-m-0"
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                      <div className="ui-card--white u-p-3">
                        <div className="ui-eyebrow u-mb-2">Continuous</div>
                        <div className="u-control-stack">
                          <div className="u-grid-4 u-gap-2">
                            <div>
                              <Select
                                label="Colorscale"
                                value={styleDraft?.continuous?.colorscale || ''}
                                onChange={(e) => setStyleDraft((prev) => ({
                                  ...prev,
                                  continuous: {
                                    ...(prev.continuous || {}),
                                    colorscale: e.target.value || undefined,
                                  },
                                }))}
                              >
                                <option value="">Auto</option>
                                {['Viridis', 'Cividis', 'YlOrRd', 'Blues', 'RdBu', 'Plasma', 'Magma'].map((s) => <option key={s} value={s}>{s}</option>)}
                              </Select>
                            </div>
                            <div>
                              <Select
                                label="Reverse"
                                value={String(styleDraft?.continuous?.reverse ?? '')}
                                onChange={(e) => setStyleDraft((prev) => ({
                                  ...prev,
                                  continuous: {
                                    ...(prev.continuous || {}),
                                    reverse: e.target.value === '' ? undefined : e.target.value === 'true',
                                  },
                                }))}
                              >
                                <option value="">Auto</option>
                                <option value="false">No</option>
                                <option value="true">Yes</option>
                              </Select>
                            </div>
                            <div>
                              <Input
                                label="Min"
                                placeholder="auto"
                                value={styleDraft?.continuous?.cmin ?? ''}
                                onChange={(e) => setStyleDraft((prev) => ({
                                  ...prev,
                                  continuous: {
                                    ...(prev.continuous || {}),
                                    cmin: parseNumberOrNull(e.target.value),
                                  },
                                }))}
                              />
                            </div>
                            <div>
                              <Input
                                label="Max"
                                placeholder="auto"
                                value={styleDraft?.continuous?.cmax ?? ''}
                                onChange={(e) => setStyleDraft((prev) => ({
                                  ...prev,
                                  continuous: {
                                    ...(prev.continuous || {}),
                                    cmax: parseNumberOrNull(e.target.value),
                                  },
                                }))}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                    <div className="u-flex u-gap-2 u-mt-2">
                      <Button
                        onClick={() => {
                          setPlotSessionOverride(effectivePlotKey, {
                            ...styleDraft,
                            order: { x: xOrderDraft, y: yOrderDraft, hue: hueOrderDraft },
                          })
                        }}
                      >
                        Apply
                      </Button>
                      {categoricalColumn && traceNames.length > 0 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            const categoricalMap: Record<string, string> = {}
                            traceNames.forEach((name) => {
                              categoricalMap[name] = colorValueOf(name)
                            })
                            const nextConfig: ProjectDisplayConfig = {
                              base_palette: {
                                categorical: {
                                  ...(baseDisplayConfig?.base_palette?.categorical || {}),
                                  [categoricalColumn]: categoricalMap,
                                },
                                continuous: { ...(baseDisplayConfig?.base_palette?.continuous || {}) },
                              },
                            }
                            if (continuousFeature && styleDraft?.continuous) {
                              nextConfig.base_palette.continuous[continuousFeature] = {
                                scale: styleDraft?.continuous?.colorscale || undefined,
                                reverse: styleDraft?.continuous?.reverse,
                              }
                            }
                            await saveProjectDisplayConfig(nextConfig, projectId)
                          }}
                        >
                          Save as Base Palette
                        </Button>
                      ) : null}
                      <Button variant="secondary" size="sm" onClick={handleResetPlot}>
                        Reset Plot
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => resetAllPlotSessionOverrides()}>
                        Reset Session
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        {activeTab === 'table' && (
          <div>
            <div className="u-flex-between-center u-mb-2 u-gap-2">
              <div className="u-text-muted u-text-body-sm">
                Showing {rowsTop.length} / {rowsAll.length}
              </div>
              <div className="u-flex u-gap-2 u-items-center">
                <Input
                  label={<span className="u-mb-0 u-shrink-0">Top N</span>}
                  type="number"
                  min={1}
                  max={Math.max(1, rowsAll.length || 1)}
                  value={tableTopN}
                  onChange={(e) => setTableTopN(Math.max(1, Number(e.target.value || 20)))}
                  containerClassName="u-flex u-items-center u-gap-2 u-m-0"
                />
                <Button
                  variant="secondary"
                  onClick={() => downloadCsv(bundle?.download?.filename || 'analysis.csv', toCsv(columns, rowsAll))}
                >
                  Download CSV
                </Button>
              </div>
            </div>
            <TableWrap>
              <Table>
                <TableHead>
                  <TableRow>
                    {columns.map((c: any) => <TableHeadCell key={c.key}>{c.label || c.key}</TableHeadCell>)}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rowsTop.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={Math.max(1, columns.length)} className="u-text-muted">
                        No rows available for current cutoff.
                      </TableCell>
                    </TableRow>
                  )}
                  {rowsTop.map((row: any, i: number) => (
                    <TableRow key={`row-${i}`}>
                      {columns.map((c: any) => <TableCell key={`${i}-${c.key}`}>{formatNum(row?.[c.key])}</TableCell>)}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableWrap>
          </div>
        )}
        {Array.isArray(bundle?.warnings) && bundle.warnings.length > 0 && (
          <div className="u-text-caption u-text-warning u-mt-3">
            {bundle.warnings.join(' | ')}
          </div>
        )}
      </div>
    </div>
  )
}
