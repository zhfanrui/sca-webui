import { useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useProjectStore } from '../stores/projectStore'
import Wizard from '../components/Wizard/Wizard'

import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'

export default function WizardPage() {
  const { projectId } = useParams<{ projectId: string }>()
  const navigate = useNavigate()
  const { currentProject, loadProject, isLoading, error } = useProjectStore()

  useEffect(() => {
    if (projectId) {
      loadProject(projectId)
    }
  }, [projectId, loadProject])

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

  if (isLoading && !currentProject) {
    return (
      <Card>
        <p>Loading project...</p>
      </Card>
    )
  }

  if (currentProject && currentProject.id !== projectId) {
    return (
      <Card>
        <p>Loading project status...</p>
      </Card>
    )
  }

  if (!currentProject) {
    return (
      <Card>
        <h2>Project not found</h2>
        <p>The requested project could not be found.</p>
        <Button onClick={() => navigate('/')}>
          Go to Dashboard
        </Button>
      </Card>
    )
  }

  return (
    <>
      {error && (
        <Alert variant="error" className="u-mt-4 u-mx-8 u-mb-6">
          <div className="u-flex-between-center">
            <span>
              <strong>Error:</strong> {error}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => useProjectStore.setState({ error: null })}
              className="ui-alert-close-btn"
            >
              ✕
            </Button>
          </div>
        </Alert>
      )}
      <Wizard />
    </>
  )
}
