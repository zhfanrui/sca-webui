import { useState, useEffect } from 'react'
import { useProjectStore } from '../../../stores/projectStore'
import { Toggle } from '../../ui/Toggle'
import { Select } from '../../ui/Select'
import { Button } from '../../ui/Button'
import { ListItem, ListContainer } from '../../ui/ListItem'
interface DataKeys {
  obs: { columns: string[]; n_rows: number; preview: any }
  var: { columns: string[]; n_rows: number; preview: any }
  obsm: { keys: string[]; details: Record<string, { shape: number[] }> }
  varm: { keys: string[]; details: Record<string, { shape: number[] }> }
  layers: { keys: string[] }
  uns: { keys: string[] }
  obsp: { keys: string[] }
  varp: { keys: string[] }
  shape: { n_obs: number; n_vars: number }
}
interface DataFile {
  name: string
  path: string
  size: number
  size_formatted: string
  modified: number
  format?: string
  batch_label?: string
  spatial_detected?: boolean
  spatial_coord_path?: string | null
}
interface DataDirectory {
  path: string
  name: string
  exists: boolean
}
const isSampleBatchKey = (key: string) => {
  const k = key.toLowerCase()
  return k.includes('sample') || k.includes('batch')
}
export default function UploadStep(props: { onNext: () => void }) {
  const { currentProject, loadProject } = useProjectStore()
  const [dataKeys, setDataKeys] = useState<DataKeys | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  // 文件浏览器状态
  const [directories, setDirectories] = useState<DataDirectory[]>([])
  const [files, setFiles] = useState<DataFile[]>([])
  const [selectedDirectory, setSelectedDirectory] = useState<string>("")
  const [selectedFiles, setSelectedFiles] = useState<DataFile[]>([])
  const [loadingFiles, setLoadingFiles] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [loadingDataKeys, setLoadingDataKeys] = useState(false)
  const [multiJoin, setMultiJoin] = useState<'inner' | 'outer'>('inner')
  const [isSpatial, setIsSpatial] = useState(false)
  const [spatialTouched, setSpatialTouched] = useState(false)
  // Fetch data keys when project status changes to not 'created'
  useEffect(() => {
    if (currentProject?.status !== 'created' && currentProject?.id) {
      fetchDataKeys(currentProject.id)
    }
    // Default to results if data is already uploaded
    if (currentProject?.status !== 'created') {
      setIsEditing(false)
    }
  }, [currentProject?.status, currentProject?.id])
  // Load directories on mount
  useEffect(() => {
    fetchDirectories()
  }, [])
  // Load files when directory changes
  useEffect(() => {
    if (selectedDirectory) {
      fetchFiles(selectedDirectory)
    }
  }, [selectedDirectory])
  useEffect(() => {
    if (selectedFiles.length === 0) return
    if (spatialTouched) return
    const autoSpatial = selectedFiles.some(f => !!f.spatial_detected)
    setIsSpatial(autoSpatial)
  }, [selectedFiles, spatialTouched])
  const fetchDirectories = async () => {
    try {
      const response = await fetch('/api/projects/browse/directories')
      if (response.ok) {
        const data = await response.json()
        setDirectories(data.directories)
        if (data.directories.length > 0 && !selectedDirectory) {
          const preferred = data.default_browse_directory
          const found = data.directories.find((d: DataDirectory) => d.path === preferred)
          setSelectedDirectory((found?.path || data.directories[0].path))
        }
      }
    } catch (error) {
      console.error('Error fetching directories:', error)
    }
  }
  const fetchFiles = async (directory: string) => {
    setLoadingFiles(true)
    try {
      const response = await fetch(`/api/projects/browse/files?directory=${encodeURIComponent(directory)}`)
      if (response.ok) {
        const data = await response.json()
        setFiles(data.files)
        setSelectedFiles([])
        setSpatialTouched(false)
        setIsSpatial(false)
      }
    } catch (error) {
      console.error('Error fetching files:', error)
    } finally {
      setLoadingFiles(false)
    }
  }
  const fetchDataKeys = async (projectId: string) => {
    setError(null)
    setLoadingDataKeys(true)
    try {
      const response = await fetch(`/api/projects/${projectId}/data-keys`)
      if (response.ok) {
        const keys = await response.json()
        setDataKeys(keys)
      } else {
        const errorText = await response.text()
        setError(`Failed to load data keys: ${errorText}`)
      }
    } catch (error) {
      setError(`Error: ${error}`)
    } finally {
      setLoadingDataKeys(false)
    }
  }
  const handleLoadData = async () => {
    if (selectedFiles.length === 0 || !currentProject) return
    setUploading(true)
    setError(null)
    useProjectStore.setState({ isLoading: true, loadingStatus: 'Loading data...' })
    try {
      const response = selectedFiles.length === 1
        ? await fetch(`/api/projects/${currentProject.id}/upload`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            file_path: selectedFiles[0].path,
            file_format: selectedFiles[0].format || '',
            is_spatial: String(isSpatial),
            spatial_platform: '', // spatialPlatform removed
          }),
        })
        : await fetch(`/api/projects/${currentProject.id}/upload-multiple`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            file_paths: selectedFiles.map(f => f.path),
            batch_labels: selectedFiles.map(f => f.batch_label || ''),
            batch_key: 'batch',
            join: multiJoin,
            is_spatial: isSpatial,
            spatial_platform: null, // spatialPlatform removed
          }),
        })
      if (!response.ok) {
        const errorData = await response.text()
        setError(`Failed to load data: ${errorData}`)
        setUploading(false)
        useProjectStore.setState({ isLoading: false, loadingStatus: null })
        return
      }
      // Refresh current project in-place and stay on Upload step.
      await loadProject(currentProject.id)
      setDataKeys(null)
      await fetchDataKeys(currentProject.id)
      setUploading(false)
      useProjectStore.setState({ isLoading: false, loadingStatus: null })
    } catch (error) {
      setError(`Error: ${error}`)
      setUploading(false)
      useProjectStore.setState({ isLoading: false, loadingStatus: null })
    }
  }
  const toggleFileSelection = (file: DataFile) => {
    const exists = selectedFiles.some(f => f.path === file.path)
    if (exists) {
      setSelectedFiles(selectedFiles.filter(f => f.path !== file.path))
    } else {
      setSelectedFiles([...selectedFiles, file])
    }
  }
  // Format data keys like scanpy output
  const formatDataKeys = (keys: DataKeys): string => {
    const lines: string[] = []
    lines.push(`AnnData object with n_obs × n_vars = ${keys.shape.n_obs} × ${keys.shape.n_vars}`)
    if (keys.obs.columns.length > 0) {
      lines.push(` obs: ${keys.obs.columns.join(', ')}`)
    }
    if (keys.var.columns.length > 0) {
      lines.push(` var: ${keys.var.columns.join(', ')}`)
    }
    if (keys.uns.keys.length > 0) {
      lines.push(` uns: ${keys.uns.keys.join(', ')}`)
    }
    if (keys.obsm.keys.length > 0) {
      lines.push(` obsm: ${keys.obsm.keys.join(', ')}`)
    }
    if (keys.varm.keys.length > 0) {
      lines.push(` varm: ${keys.varm.keys.join(', ')}`)
    }
    if (keys.layers.keys.length > 0) {
      lines.push(` layers: ${keys.layers.keys.join(', ')}`)
    }
    if (keys.obsp.keys.length > 0) {
      lines.push(` obsp: ${keys.obsp.keys.join(', ')}`)
    }
    if (keys.varp.keys.length > 0) {
      lines.push(` varp: ${keys.varp.keys.join(', ')}`)
    }
    return lines.join('\n')
  }
  // Show data summary and keys if data is uploaded
  const isUploaded = currentProject?.status !== 'created' && currentProject?.status !== undefined
  if (isUploaded && !isEditing) {
    return (
      <div className="ui-fade-in">
        <div className="ui-card">
          <div className="ui-card__header-row">
            <h4 className="u-success-title">
              <span className="u-checkmark">✓</span> Data Loaded Successfully
            </h4>
            <Button variant="secondary" size="sm" onClick={() => setIsEditing(true)}>
              Change File
            </Button>
          </div>
          <div className="ui-metric-panel u-grid-autofit-200 u-gap-6">
            <div className="data-item-simple">
              <label className="u-metric-label">File Name</label>
              <div className="u-metric-value">{currentProject?.data_path?.split('/').pop()}</div>
            </div>
            <div className="data-item-simple">
              <label className="u-metric-label">Cells × Genes</label>
              <div className="u-metric-value">
                {currentProject?.n_cells?.toLocaleString()} × {currentProject?.n_genes?.toLocaleString()}
              </div>
            </div>
            <div className="data-item-simple">
              <label className="u-metric-label">Modality</label>
              <div className="u-metric-value">
                {currentProject?.modality === 'spatial' ? 'Spatial' : 'Single-cell'}
              </div>
            </div>
          </div>
          <div className="u-mt-6">
            <div className="u-flex-between-center u-mb-4">
              <h5 className="u-h6 u-text-muted u-m-0">Anndata Structure</h5>
              <Button
                onClick={() => currentProject?.id && fetchDataKeys(currentProject.id)}
                variant="secondary"
                size="sm"
                isLoading={loadingDataKeys}
              >
                Refresh
              </Button>
            </div>
            <div className="ui-card--base u-p-4">
              {loadingDataKeys ? (
                <div className="u-flex u-items-center u-gap-2 u-text-muted">
                  <span className="spinner"></span>
                  <span>Loading AnnData structure...</span>
                </div>
              ) : dataKeys ? (
                <pre className="u-m-0 u-text-slate-700 u-whitespace-pre-wrap">
                  <code>{formatDataKeys(dataKeys)}</code>
                </pre>
              ) : (
                <div className="u-text-muted">
                  No AnnData structure loaded yet. Select file(s) and click Refresh.
                </div>
              )}
            </div>
          </div>
          <div className="u-flex-gap-4 u-mt-8">
            <Button onClick={props.onNext} className="u-flex-1">
              Next Step: {(currentProject?.obs_keys || []).some(isSampleBatchKey) ? 'Metadata Mapping' : 'Quality Control'}
            </Button>
          </div>
        </div>
        {error && (
          <div className="ui-alert ui-alert--error u-mt-4">
            {error}
          </div>
        )}
      </div>
    )
  }
  return (
    <div className="ui-fade-in">
      <div className="ui-card">
        <h4 className="u-section-title">
          Select Data File
        </h4>
        {/* Directory Selection */}
        <Select
          label="Data Directory"
          value={selectedDirectory}
          onChange={(e) => setSelectedDirectory(e.target.value)}
          containerClassName="u-mb-6"
        >
          {directories.map(dir => (
            <option key={dir.path} value={dir.path}>{dir.name}</option>
          ))}
        </Select>
        {/* File List */}
        <div className="form-group u-mb-6">
          <label>Available Files ({files.length})</label>
          <ListContainer>
            {loadingFiles ? (
              <div className="u-p-2-center">
                <span className="spinner"></span>
              </div>
            ) : files.length === 0 ? (
              <div className="u-p-2-center u-text-muted">
                No supported files found in this directory
              </div>
            ) : (
              <div className="u-mb-6">
                {files.map(file => (
                  <ListItem
                    key={file.path}
                    className="u-cursor-pointer"
                    selected={selectedFiles.some(f => f.path === file.path)}
                    onClick={() => toggleFileSelection(file)}
                    title={file.name}
                    subtle={file.path}
                    action={
                      <span className="u-text-muted u-text-sm">
                        {file.size_formatted}
                      </span>
                    }
                  />
                ))}
              </div>
            )}
          </ListContainer>
        </div>
        {/* Selected File Info */}
        {selectedFiles.length > 0 && (
          <div className="ui-card--success u-mb-8">
            <div className="u-flex-between-center u-mb-4">
              <div className="u-flex u-items-center u-gap-2">
                <h5 className="u-m-0 u-text-success">Selected Files</h5>
                <span className="u-text-body-sm u-text-success-dark">
                  (<strong>{selectedFiles.length}</strong> items)
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedFiles([])
                  setSpatialTouched(false)
                  setIsSpatial(false)
                }}
              >
                Clear All
              </Button>
            </div>

            {/* Configuration Area */}
            <div className="u-control-stack u-mb-4">
              <div className="u-grid-2-12-8 u-gap-3">
                <div className="u-flex-1">
                  <Toggle
                    checked={isSpatial}
                    onChange={(e) => {
                      setIsSpatial(e.target.checked)
                      setSpatialTouched(true)
                    }}
                    falseLabel="Single Cell"
                    trueLabel="Spatial"
                    containerClassName="u-h-full"
                  />
                </div>
                {selectedFiles.length > 1 && (
                  <div className="u-flex-2">
                    <Select
                      value={multiJoin}
                      onChange={(e) => setMultiJoin(e.target.value as 'inner' | 'outer')}
                      fullWidth={true}
                    >
                      <option value="inner">Merge: Intersection (Common Genes)</option>
                      <option value="outer">Merge: Union (All Genes)</option>
                    </Select>
                  </div>
                )}
              </div>
              <div className="u-text-caption u-text-success-dark u-mt-1">
                {selectedFiles.some(f => !!f.spatial_detected)
                  ? '• Detected coordinate-like files. Spatial mode auto-enabled.'
                  : (isSpatial
                    ? (selectedFiles.length > 1
                      ? '• Spatial mode enabled for multi-sample upload.'
                      : '• Spatial mode enabled for this upload.')
                    : '• Keep spatial mode off for regular single-cell uploads.')}
              </div>
            </div>

            <ListContainer variant="success">
              {selectedFiles.map(file => (
                <ListItem
                  key={file.path}
                  variant="success"
                  title={file.name}
                  subtle={file.path}
                  note={file.spatial_coord_path ? `Coord: ${file.spatial_coord_path}` : undefined}
                />
              ))}
            </ListContainer>

            {selectedFiles.length > 1 && (
              <div className="u-mt-3 u-text-caption u-text-success-dark">
                Multiple files will be merged into one project with batch key <code>batch</code>.
              </div>
            )}
          </div>
        )}
        {/* Load Button */}
        <div className="u-flex-gap-4">
          <Button
            onClick={handleLoadData}
            disabled={selectedFiles.length === 0 || uploading}
            isLoading={uploading}
            className="u-flex-1"
          >
            {selectedFiles.length > 1 ? 'Load & Merge Selected Files' : 'Load Selected File'}
          </Button>
          {isEditing && (
            <Button variant="secondary" onClick={() => setIsEditing(false)}>
              Cancel
            </Button>
          )}
        </div>
        {error && (
          <div className="ui-alert ui-alert--error u-mt-6">
            {error}
          </div>
        )}
      </div>
      <div className="ui-card ui-card--info u-mt-6">
        <h5 className="u-h6 u-text-info u-mt-0">Supported Formats</h5>
        <ul className="u-m-0 u-pl-5 u-text-info">
          <li>H5AD (AnnData)</li>
          <li>10X Genomics (H5 or MTX directory)</li>
          <li>Loom files</li>
        </ul>
      </div>
    </div>
  )
}
