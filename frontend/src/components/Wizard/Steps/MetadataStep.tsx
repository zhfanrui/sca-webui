import { useEffect, useMemo, useState } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { Input } from '../../ui/Input'
import { Select } from '../../ui/Select'
import { Button } from '../../ui/Button'
import { Table, TableHead, TableBody, TableRow, TableHeadCell, TableCell, TableWrap } from '../../ui/Table'

const BARCODE_SOURCE_KEY = 'barcode'
const BARCODE_PREVIEW_LIMIT = 20
const isSampleBatchKey = (key: string) => {
  const k = key.toLowerCase()
  return k.includes('sample') || k.includes('batch')
}
type RowMap = Record<string, Record<string, string>>
export default function MetadataStep(props: { onNext: () => void }) {
  const { currentProject, getObsValues, getObsMap, runAnalysisStep, isLoading } = useProjectStore()
  const [sourceColumn, setSourceColumn] = useState('')
  const [existingSourceIds, setExistingSourceIds] = useState<string[]>([])
  const [customSourceIds, setCustomSourceIds] = useState<string[]>([])
  const [targetFields, setTargetFields] = useState<string[]>([])
  const [rowMap, setRowMap] = useState<RowMap>({})
  const [loading, setLoading] = useState(false)
  const [loadingFieldMap, setLoadingFieldMap] = useState(false)
  const [isEditing, setIsEditing] = useState(true)
  const [fieldToAdd, setFieldToAdd] = useState('')
  const [newFieldName, setNewFieldName] = useState('')
  const [barcodeBatchSuffixes, setBarcodeBatchSuffixes] = useState<string[]>([])
  const allObsKeys = useMemo(() => (currentProject?.obs_keys || []).map(String), [currentProject?.obs_keys])
  const candidateSourceKeys = useMemo(
    () => [BARCODE_SOURCE_KEY, ...allObsKeys],
    [allObsKeys]
  )
  const sourceIds = useMemo(
    () => Array.from(new Set([...existingSourceIds, ...customSourceIds])),
    [existingSourceIds, customSourceIds]
  )
  const isBarcodeSource = sourceColumn === BARCODE_SOURCE_KEY
  useEffect(() => {
    if (!currentProject?.id) return
    const preferred = allObsKeys.find(isSampleBatchKey) || BARCODE_SOURCE_KEY
    setSourceColumn(preferred)
    setExistingSourceIds([])
    setCustomSourceIds([])
    setTargetFields(preferred ? [preferred] : [])
    setRowMap({})
    setFieldToAdd('')
    setNewFieldName('')
    setBarcodeBatchSuffixes([])
    setIsEditing(!(currentProject?.status === 'metadata' || currentProject?.status === 'qc' || currentProject?.status === 'normalized' || currentProject?.status === 'pca' || currentProject?.status === 'neighbors' || currentProject?.status === 'umap' || currentProject?.status === 'completed'))
  }, [currentProject?.id, allObsKeys.join('|')])
  useEffect(() => {
    let cancelled = false
    const loadSourceIds = async () => {
      if (!currentProject?.id || !sourceColumn) return
      setLoading(true)
      try {
        const data = await getObsValues(sourceColumn, sourceColumn === BARCODE_SOURCE_KEY ? BARCODE_PREVIEW_LIMIT : undefined)
        if (cancelled) return
        const ids = (data?.values || []).map(String)
        setExistingSourceIds(ids)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    loadSourceIds()
    return () => { cancelled = true }
  }, [currentProject?.id, sourceColumn, getObsValues])
  useEffect(() => {
    let cancelled = false
    const loadBarcodeSuffixes = async () => {
      if (!currentProject?.id || sourceColumn !== BARCODE_SOURCE_KEY) {
        setBarcodeBatchSuffixes([])
        return
      }
      const batchKey = currentProject.batch_key
      if (!batchKey || batchKey === BARCODE_SOURCE_KEY) {
        setBarcodeBatchSuffixes([])
        return
      }
      try {
        const data = await getObsValues(batchKey, 2000)
        if (cancelled) return
        const values = (data?.values || []).map(String).filter(Boolean)
        setBarcodeBatchSuffixes(values)
      } catch {
        if (!cancelled) setBarcodeBatchSuffixes([])
      }
    }
    loadBarcodeSuffixes()
    return () => { cancelled = true }
  }, [currentProject?.id, currentProject?.batch_key, sourceColumn, getObsValues])
  useEffect(() => {
    setRowMap(prev => {
      const next: RowMap = { ...prev }
      sourceIds.forEach((id) => {
        if (!next[id]) next[id] = {}
        targetFields.forEach((f) => {
          if (next[id][f] === undefined) next[id][f] = f === sourceColumn ? id : ''
        })
      })
      return next
    })
  }, [sourceIds.join('|'), targetFields.join('|'), sourceColumn])
  const availableFields = allObsKeys.filter(k => !targetFields.includes(k))
  const formatSourceIdForDisplay = (id: string) => {
    if (!isBarcodeSource) return id
    for (const suffix of barcodeBatchSuffixes) {
      const token = `-${suffix}`
      if (suffix && id.endsWith(token)) {
        return id.slice(0, -token.length)
      }
    }
    return id
  }
  const ensureField = (field: string) => {
    const f = field.trim()
    if (!f || targetFields.includes(f)) return
    setTargetFields(prev => [...prev, f])
    setRowMap(prev => {
      const next = { ...prev }
      Object.keys(next).forEach((id) => {
        if (!next[id]) next[id] = {}
        if (next[id][f] === undefined) next[id][f] = ''
      })
      return next
    })
    setFieldToAdd('')
    setNewFieldName('')
  }
  const addExistingField = async (field: string) => {
    const f = field.trim()
    if (!f || targetFields.includes(f) || !sourceColumn) return
    ensureField(f)
    setLoadingFieldMap(true)
    try {
      const { mapping } = await getObsMap(sourceColumn, f)
      setRowMap(prev => {
        const next: RowMap = { ...prev }
        sourceIds.forEach((id) => {
          if (!next[id]) next[id] = {}
          if (mapping[id] !== undefined) {
            next[id][f] = String(mapping[id])
          }
        })
        return next
      })
    } finally {
      setLoadingFieldMap(false)
    }
  }
  const removeField = (field: string) => {
    if (field === sourceColumn) return
    setTargetFields(prev => prev.filter(f => f !== field))
    setRowMap(prev => {
      const next: RowMap = {}
      Object.entries(prev).forEach(([id, row]) => {
        const { [field]: _omit, ...rest } = row
        next[id] = rest
      })
      return next
    })
  }
  const updateCell = (id: string, field: string, value: string) => {
    setRowMap(prev => ({
      ...prev,
      [id]: {
        ...(prev[id] || {}),
        [field]: value
      }
    }))
  }
  const handleApply = async () => {
    const assignments: RowMap = {}
    sourceIds.forEach((id) => {
      const row = rowMap[id] || {}
      const normalized: Record<string, string> = {}
      targetFields.forEach((f) => {
        const v = (row[f] ?? '').toString()
        if (v.trim() !== '') normalized[f] = v
      })
      if (Object.keys(normalized).length > 0) assignments[id] = normalized
    })
    await runAnalysisStep('metadata', {
      source_column: sourceColumn,
      assignments
    })
    setIsEditing(false)
  }
  const showResults = !isEditing && (currentProject?.status === 'metadata' || currentProject?.status === 'qc' || currentProject?.status === 'normalized' || currentProject?.status === 'pca' || currentProject?.status === 'neighbors' || currentProject?.status === 'umap' || currentProject?.status === 'completed')
  if (showResults) {
    return (
      <div className="ui-card ui-fade-in">
        <div className="ui-card__header-row">
          <h4 className="u-success-title">✓ Metadata Mapping Applied</h4>
          <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>Edit Mapping</Button>
        </div>
        <Button onClick={props.onNext}>Next Step: Quality Control</Button>
      </div>
    )
  }
  return (
    <div className="ui-card ui-fade-in">
      <h4 className="u-mt-0 u-mb-4">Metadata Mapping</h4>
      <p className="u-text-muted u-mt-0">
        Map any source id to any metadata fields.
      </p>
      <div className="u-grid-autofit-240 u-gap-4 u-mb-4">
        <div className="form-group">
          <Select
            label="Source Key"
            value={sourceColumn}
            onChange={(e) => setSourceColumn(e.target.value)}
            containerClassName="u-mb-0"
          >
            {candidateSourceKeys.map(k => (
              <option key={k} value={k}>
                {k === BARCODE_SOURCE_KEY ? 'barcode (obs_names)' : k}
              </option>
            ))}
          </Select>
        </div>
        <div className="form-group">
          <label>Add Existing Field</label>
          <div className="u-flex u-items-center u-gap-2">
            <Select
              value={fieldToAdd}
              onChange={(e) => setFieldToAdd(e.target.value)}
              containerClassName="u-m-0"
            >
              <option value="">Select field...</option>
              {availableFields.map(k => <option key={k} value={k}>{k}</option>)}
            </Select>
            <Button
              variant="secondary"
              onClick={() => addExistingField(fieldToAdd)}
              disabled={!fieldToAdd || !sourceColumn}
              isLoading={loadingFieldMap}
            >
              Add
            </Button>
          </div>
        </div>
        <div className="form-group">
          <label>Add New Field</label>
          <div className="u-flex u-gap-2">
            <Input
              value={newFieldName}
              onChange={(e) => setNewFieldName(e.target.value)}
              placeholder="e.g. condition"
              containerClassName="u-m-0"
            />
            <Button variant="secondary" onClick={() => ensureField(newFieldName)} disabled={!newFieldName.trim()}>Add</Button>
          </div>
        </div>
      </div>
      {isBarcodeSource && (
        <div className="ui-note--info u-mb-3">
          Barcode mode preview: showing first {BARCODE_PREVIEW_LIMIT} rows to keep the UI responsive.
        </div>
      )}
      {loading ? (
        <div className="spinner-container">Loading source ids...</div>
      ) : (
        <TableWrap>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeadCell className="u-text-left">Source ID ({sourceColumn})</TableHeadCell>
                {targetFields.map((f) => (
                  <TableHeadCell key={f} className="u-text-left">
                    <div className="u-flex-between-center u-gap-2">
                      <span>{f}</span>
                      {f !== sourceColumn && (
                        <Button variant="secondary" size="sm" onClick={() => removeField(f)}>x</Button>
                      )}
                    </div>
                  </TableHeadCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {sourceIds.map((id) => (
                <TableRow key={id}>
                  <TableCell><span className="ui-tag ui-tag--status">{formatSourceIdForDisplay(id)}</span></TableCell>
                  {targetFields.map((f) => (
                    <TableCell key={`${id}-${f}`}>
                      <Input
                        type="text"
                        value={rowMap[id]?.[f] ?? ''}
                        onChange={(e) => updateCell(id, f, e.target.value)}
                        placeholder={f === sourceColumn ? id : ''}
                        containerClassName="u-m-0"
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableWrap>
      )}
      <div className="u-flex-gap-4 u-mt-4">
        <Button onClick={handleApply} disabled={isLoading || !sourceColumn} isLoading={isLoading}>
          Apply Metadata Mapping
        </Button>
      </div>
    </div>
  )
}
