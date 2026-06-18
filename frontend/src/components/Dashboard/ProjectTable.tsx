import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CardHeader } from '../ui/Card'
import { Button } from '../ui/Button'
import { Alert } from '../ui/Alert'
import { StatusBadge, SpeciesBadge, ModalityBadge } from '../ui/Badge'
import { Project } from '../../types'
import { Checkbox } from '../ui/Checkbox'
import { Table, TableHead, TableBody, TableRow, TableHeadCell, TableCell, TableWrap } from '../ui/Table'

interface ProjectTableProps {
    projects: Project[]
    isLoading: boolean
    highlightId: string | null
    selectedProjects: string[]
    onSelectionChange: (projectId: string, checked: boolean) => void
    onSelectAll: (checked: boolean) => void
    onDeleteProject: (e: React.MouseEvent, projectId: string) => void
    onExportConfig: (projectId: string, projectName: string) => void
    onNewProjectClick: () => void
    onImportConfigClick: () => void
}

export function ProjectTable({
    projects,
    isLoading,
    highlightId,
    selectedProjects,
    onSelectionChange,
    onSelectAll,
    onDeleteProject,
    onExportConfig,
    onNewProjectClick,
    onImportConfigClick,
}: ProjectTableProps) {
    const navigate = useNavigate()

    return (
        <Card>
            <CardHeader
                title="My Projects"
                subtitle="Sorted by most recent"
            />

            {isLoading && projects.length === 0 ? (
                <div className="u-p-3-center">
                    <p>Loading projects...</p>
                </div>
            ) : projects.length === 0 ? (
                <Alert variant="info" className="u-p-3-center">
                    <p className="u-mb-4">
                        No projects yet. Create a new project or import a config to get started.
                    </p>
                    <div className="u-flex u-gap-3 u-justify-center">
                        <Button onClick={onNewProjectClick}>
                            New Project
                        </Button>
                        <Button variant="secondary" onClick={onImportConfigClick}>
                            Import Config
                        </Button>
                    </div>
                </Alert>
            ) : (
                <TableWrap>
                    <Table>
                        <TableHead>
                            <TableRow>
                                <TableHeadCell>
                                    <Checkbox
                                        checked={selectedProjects.length === projects.length && projects.length > 0}
                                        onChange={(e) => onSelectAll(e.target.checked)}
                                    />
                                </TableHeadCell>
                                <TableHeadCell>Project Name</TableHeadCell>
                                <TableHeadCell>Status</TableHeadCell>
                                <TableHeadCell>Modality</TableHeadCell>
                                <TableHeadCell>Species</TableHeadCell>
                                <TableHeadCell className="u-text-right">Cells</TableHeadCell>
                                <TableHeadCell className="u-text-right">Genes</TableHeadCell>
                                <TableHeadCell>Created At</TableHeadCell>
                                <TableHeadCell className="u-text-right">Actions</TableHeadCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {[...projects]
                                .sort(
                                    (a, b) =>
                                        new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
                                )
                                .map((project) => (
                                    <TableRow
                                        key={project.id}
                                        className={
                                            project.id === highlightId
                                                ? 'u-anim-highlight-pulse u-bg-primary-10 u-border-l-4-primary'
                                                : ''
                                        }
                                        id={`project-${project.id}`}
                                    >
                                        <TableCell>
                                            <Checkbox
                                                checked={selectedProjects.includes(project.id)}
                                                onChange={(e) => onSelectionChange(project.id, e.target.checked)}
                                                onClick={(e) => e.stopPropagation()}
                                            />
                                        </TableCell>
                                        <TableCell className="u-fw-600">
                                            {project.name}
                                            {project.id === highlightId && (
                                                <span className="ui-new-indicator-pill">NEW</span>
                                            )}
                                        </TableCell>
                                        <TableCell><StatusBadge status={project.status} /></TableCell>
                                        <TableCell><ModalityBadge modality={project.modality} /></TableCell>
                                        <TableCell><SpeciesBadge species={project.species} /></TableCell>
                                        <TableCell className="u-text-right u-font-mono">
                                            {project.n_cells?.toLocaleString() || '-'}
                                        </TableCell>
                                        <TableCell className="u-text-right u-font-mono">
                                            {project.n_genes?.toLocaleString() || '-'}
                                        </TableCell>
                                        <TableCell className="u-text-muted">
                                            {new Date(project.created_at).toLocaleDateString()}
                                        </TableCell>
                                        <TableCell>
                                            <div className="u-flex u-gap-2 u-justify-end">
                                                {project.status === 'created' || project.status === 'uploaded' ? (
                                                    <Button size="sm" onClick={() => navigate(`/wizard/${project.id}`)}>
                                                        Start
                                                    </Button>
                                                ) : (
                                                    <>
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() => navigate(`/wizard/${project.id}`)}
                                                        >
                                                            Continue
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            onClick={() => navigate(`/explorer/${project.id}`)}
                                                        >
                                                            Explore
                                                        </Button>
                                                    </>
                                                )}

                                                <Button
                                                    variant="secondary"
                                                    size="sm"
                                                    title="Export Config"
                                                    onClick={() => onExportConfig(project.id, project.name)}
                                                >
                                                    ⚙️
                                                </Button>
                                                <Button
                                                    variant="danger"
                                                    size="sm"
                                                    title="Delete Project"
                                                    onClick={(e) => onDeleteProject(e, project.id)}
                                                >
                                                    ×
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                        </TableBody>
                    </Table>
                </TableWrap>
            )}
        </Card>
    )
}
