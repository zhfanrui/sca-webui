import React, { useState } from 'react'
import { Card, CardHeader } from '../ui/Card'
import { Button } from '../ui/Button'
import { useProjectStore } from '../../stores/projectStore'
import { useNavigate } from 'react-router-dom'

import { Input } from '../ui/Input'

export function CreateProjectCard() {
    const navigate = useNavigate()
    const { createProject, isLoading } = useProjectStore()
    const [newProjectName, setNewProjectName] = useState('')

    const handleCreateProject = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!newProjectName.trim()) return

        try {
            const project = await createProject(newProjectName)
            navigate(`/wizard/${project.id}`)
        } catch {
            alert('Failed to create project')
        }
    }

    return (
        <Card variant="accent-light" animated>
            <CardHeader title="Create New Project" />
            <form onSubmit={handleCreateProject}>
                <div className="input-group">
                    <div className="u-flex-1">
                        <Input
                            label="Project Name"
                            type="text"
                            value={newProjectName}
                            onChange={(e) => setNewProjectName(e.target.value)}
                            placeholder="e.g. My Single Cell Analysis"
                            required
                            autoFocus
                        />
                    </div>
                    <Button type="submit" disabled={isLoading} isLoading={isLoading} className="u-mt-6">
                        Create Project
                    </Button>
                </div>
            </form>
        </Card>
    )
}
