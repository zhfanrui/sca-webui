import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useProjectStore } from '../stores/projectStore'
import type { SecondaryContent } from '../types'
import MainCanvas from '../components/Explorer/MainCanvas'
import SidePanel from '../components/Explorer/SidePanel'
import LeftSidebar from '../components/Explorer/LeftSidebar'
import BottomPlotPanel from '../components/Explorer/BottomPlotPanel'

import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Toggle } from '../components/ui/Toggle'

export default function ExplorerPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const navigate = useNavigate()

  const { currentProject, loadProject, isLoading, checkData, dataCheck } = useProjectStore()
  const [secondaryContent, setSecondaryContent] = useState<SecondaryContent | null>(null)
  const [centerTab, setCenterTab] = useState<'embedding' | 'secondary'>('embedding')

  const handleShowAnalysisBundle = (bundle: any) => {
    setSecondaryContent({ type: 'analysis_bundle', payload: bundle })
    setCenterTab('secondary')
  }

  useEffect(() => {
    if (!projectId) return

    loadProject(projectId)
    checkData(projectId)
    setSecondaryContent(null)
    setCenterTab('embedding')
  }, [projectId, loadProject, checkData])

  if (!projectId) {
    return (
      <Card>
        <h2>No Project Selected</h2>
        <p>Please create or select a project from the Dashboard first.</p>
        <Button onClick={() => navigate('/')}>
          Go to Dashboard
        </Button>
      </Card>
    )
  }

  if (isLoading) {
    return (
      <div className="ui-app-shell">
        <div className="ui-pane ui-pane--left ui-pane-shell">
          <div className="ui-skeleton ui-skeleton--line ui-skeleton--w40"></div>
          <div className="ui-skeleton ui-skeleton--block ui-skeleton--h32"></div>
          <div className="ui-skeleton ui-skeleton--line ui-skeleton--w30 ui-skeleton--mb-sm"></div>
          <div className="ui-skeleton ui-skeleton--block ui-skeleton--h32 ui-skeleton--mb-lg"></div>
          <div className="ui-skeleton ui-skeleton--line ui-skeleton--w50"></div>
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="ui-skeleton ui-skeleton--item"></div>
          ))}
        </div>

        <div className="ui-center-pane">
          <div className="ui-toggle-group u-h-45"></div>
          <div className="u-flex u-flex-1 u-bg-slate-50 u-items-center u-justify-center">
            <div className="u-text-center">
              <div className="spinner u-mx-auto u-mb-4"></div>
              <p className="u-text-muted">Loading project data...</p>
            </div>
          </div>
        </div>

        <div className="ui-pane ui-pane--right ui-pane-shell">
          <div className="ui-skeleton ui-skeleton--line ui-skeleton--w60"></div>
          <div className="ui-skeleton ui-skeleton--block ui-skeleton--h32"></div>
          <div className="ui-skeleton ui-skeleton--block ui-skeleton--h100 ui-skeleton--mb-xl"></div>
          <div className="ui-skeleton ui-skeleton--line ui-skeleton--w50"></div>
          <div className="ui-skeleton ui-skeleton--block ui-skeleton--h32 ui-skeleton--mb-sm"></div>
          <div className="ui-skeleton ui-skeleton--block ui-skeleton--h32 ui-skeleton--mb-sm"></div>
        </div>
      </div>
    )
  }

  if (!dataCheck) {
    return (
      <div className="ui-app-shell">
        <div className="ui-pane ui-pane--left ui-pane-shell">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="ui-skeleton ui-skeleton--item ui-skeleton--mb-lg ui-skeleton--flat"
            ></div>
          ))}
        </div>
        <div className="ui-center-pane ui-pane-center-loading">
          <div className="spinner"></div>
        </div>
      </div>
    )
  }

  if (!currentProject) {
    return (
      <Card>
        <h2>Project Not Found</h2>
        <p>The requested project could not be found.</p>
        <Button onClick={() => navigate('/')}>
          Go to Dashboard
        </Button>
      </Card>
    )
  }

  if (!dataCheck.has_data) {
    return (
      <Card>
        <h2>No Data Available</h2>
        <p>This project doesn't have any data uploaded yet.</p>
        <Button onClick={() => navigate(`/wizard/${projectId}`)}>
          Upload Data
        </Button>
      </Card>
    )
  }

  const hasEmbeddings = dataCheck.available_embeddings?.length > 0
  if (!hasEmbeddings) {
    return (
      <Card>
        <h2>No Embeddings Available</h2>
        <p>This data doesn't have any dimensionality reduction embeddings (UMAP, PCA, t-SNE, etc.)</p>
        <p>You need to run the analysis workflow or upload data with pre-computed embeddings.</p>
        <Button onClick={() => navigate(`/wizard/${projectId}`)}>
          Run Analysis
        </Button>
      </Card>
    )
  }

  return (
    <div className="ui-app-shell">
      <LeftSidebar
        availableObsColumns={dataCheck.available_obs_columns}
        availableEmbeddings={dataCheck.available_embeddings}
      />

      <div className="ui-center-pane">
        <div className="u-shrink-0 u-w-full">
          <Toggle
            checked={centerTab === 'secondary'}
            onChange={(e) => setCenterTab(e.target.checked ? 'secondary' : 'embedding')}
            falseLabel="Embedding"
            trueLabel="Results"
            containerClassName="u-w-full"
            equalWidth={true}
          />
        </div>

        <div className="u-flex-1 u-relative u-min-h-0">
          {centerTab === 'embedding' && (
            <MainCanvas availableEmbeddings={dataCheck.available_embeddings} />
          )}
          {centerTab === 'secondary' && <BottomPlotPanel secondaryContent={secondaryContent} />}
        </div>
      </div>

      <div className="ui-pane ui-pane--right">
        <SidePanel
          availableObsColumns={dataCheck.available_obs_columns}
          hasSpatialCoords={Boolean(dataCheck.has_spatial_coords)}
          onShowAnalysisBundle={handleShowAnalysisBundle}
        />
      </div>
    </div>
  )
}
