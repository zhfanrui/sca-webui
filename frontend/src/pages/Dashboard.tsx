import React, { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useProjectStore } from '../stores/projectStore'

import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { CreateProjectCard } from '../components/Dashboard/CreateProjectCard'
import { MergeProjectsCard } from '../components/Dashboard/MergeProjectsCard'
import { GlobalSettingsCard } from '../components/Dashboard/GlobalSettingsCard'
import { ProjectTable } from '../components/Dashboard/ProjectTable'

export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams()
  const highlightId = searchParams.get('highlight')

  const {
    projects,
    fetchProjects,
    deleteProject,
    isLoading,
  } = useProjectStore()

  const [showCreateForm, setShowCreateForm] = useState(false)
  const [selectedProjects, setSelectedProjects] = useState<string[]>([])
  const [showMergeDialog, setShowMergeDialog] = useState(false)
  const [showSettings, setShowSettings] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const didFetch = useRef(false)

  useEffect(() => {
    if (!highlightId) return
    const timer = setTimeout(() => {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('highlight')
        return next
      })
    }, 3000)
    return () => clearTimeout(timer)
  }, [highlightId, setSearchParams])

  useEffect(() => {
    if (didFetch.current) return
    didFetch.current = true
    fetchProjects()
  }, [fetchProjects])

  const handleDeleteProject = async (e: React.MouseEvent, projectId: string) => {
    e.stopPropagation()
    e.preventDefault()
    if (!confirm('Are you sure you want to delete this project?')) return
    await deleteProject(projectId)
  }

  const handleProjectSelection = (projectId: string, checked: boolean) => {
    setSelectedProjects((prev) => {
      if (checked) return prev.includes(projectId) ? prev : [...prev, projectId]
      return prev.filter((id) => id !== projectId)
    })
  }

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedProjects(projects.map((p) => p.id))
    } else {
      setSelectedProjects([])
    }
  }

  const handleImportConfig = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      await useProjectStore.getState().importConfig(file)
    } catch (error) {
      alert('Failed to import config: ' + (error as Error).message)
    } finally {
      e.target.value = ''
    }
  }

  const handleExportConfig = async (projectId: string, projectName: string) => {
    let url: string | null = null
    try {
      await useProjectStore.getState().loadProject(projectId)
      const config = await useProjectStore.getState().exportConfig()
      const blob = new Blob([config], { type: 'application/yaml' })
      url = URL.createObjectURL(blob)

      const a = document.createElement('a')
      a.href = url
      a.download = `${projectName}_config.yaml`
      a.click()
    } catch (error) {
      alert('Failed to export config: ' + (error as Error).message)
    } finally {
      if (url) URL.revokeObjectURL(url)
    }
  }

  return (
    <div className="ui-layout">
      <aside className="ui-layout__sidebar">
        <div className="ui-project-brief">
          <h2>Dashboard</h2>
          <div className="meta">
            <Badge variant="info">{projects.length} Projects</Badge>
          </div>
        </div>

        <div className="ui-stepper">
          <Button block className="u-mb-2" onClick={() => setShowCreateForm((v) => !v)}>
            {showCreateForm ? 'Cancel Creation' : 'New Project'}
          </Button>
          <Button
            variant="secondary"
            block
            className="u-mb-2"
            onClick={() => fileInputRef.current?.click()}
          >
            Import Config
          </Button>
          <Button
            variant="secondary"
            block
            className="u-mb-6"
            onClick={() => setShowMergeDialog(true)}
            disabled={selectedProjects.length < 2}
            title={selectedProjects.length < 2 ? 'Select at least 2 projects to merge' : 'Merge selected projects'}
          >
            Merge Selected ({selectedProjects.length})
          </Button>
          <Button
            variant="secondary"
            block
            className="u-mb-6"
            onClick={() => setShowSettings(!showSettings)}
          >
            {showSettings ? 'Close Settings' : 'Global Settings'}
          </Button>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImportConfig}
            accept=".yaml,.yml"
            className="u-hidden"
          />
        </div>

        <div className="ui-sidebar-footer">
          <div className="u-text-muted">
            <p>© 2026 SCA WebUI</p>
            <p>Single Cell Analysis Terminal</p>
          </div>
        </div>
      </aside>

      <main className="ui-layout__content">
        <div>
          {showCreateForm && <CreateProjectCard />}
          {showMergeDialog && (
            <MergeProjectsCard
              selectedProjects={selectedProjects}
              onCancel={() => setShowMergeDialog(false)}
              onSuccess={() => {
                setShowMergeDialog(false)
                setSelectedProjects([])
              }}
            />
          )}
          {showSettings && <GlobalSettingsCard />}

          <ProjectTable
            projects={projects}
            isLoading={isLoading}
            highlightId={highlightId}
            selectedProjects={selectedProjects}
            onSelectionChange={handleProjectSelection}
            onSelectAll={handleSelectAll}
            onDeleteProject={handleDeleteProject}
            onExportConfig={handleExportConfig}
            onNewProjectClick={() => setShowCreateForm(true)}
            onImportConfigClick={() => fileInputRef.current?.click()}
          />
        </div>
      </main>
    </div>
  )
}
