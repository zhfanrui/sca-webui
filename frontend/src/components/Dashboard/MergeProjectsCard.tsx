import React, { useState } from 'react'
import { Card, CardHeader } from '../ui/Card'
import { Button } from '../ui/Button'
import { useProjectStore } from '../../stores/projectStore'
import { useNavigate } from 'react-router-dom'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'

interface MergeProjectsCardProps {
    selectedProjects: string[]
    onCancel: () => void
    onSuccess: () => void
}

export function MergeProjectsCard({ selectedProjects, onCancel, onSuccess }: MergeProjectsCardProps) {
    const navigate = useNavigate()
    const { mergeProjects, isLoading } = useProjectStore()
    const [mergeName, setMergeName] = useState('')
    const [mergeJoin, setMergeJoin] = useState<'inner' | 'outer'>('inner')

    const handleMergeProjects = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!mergeName.trim() || selectedProjects.length < 2) return

        try {
            const project = await mergeProjects(selectedProjects, mergeName, 'batch', mergeJoin)
            onSuccess()
            navigate(`/wizard/${project.id}?highlight=${project.id}`)
        } catch (error) {
            alert('Failed to merge projects: ' + (error as Error).message)
        }
    }

    return (
        <Card variant="accent-primary" animated>
            <CardHeader
                title="Merge Projects"
                subtitle={`Merging ${selectedProjects.length} projects into a new combined project.`}
            />
            <form onSubmit={handleMergeProjects}>
                <div className="input-group u-mb-4">
                    <div className="u-flex-1">
                        <Input
                            label="New Project Name"
                            type="text"
                            value={mergeName}
                            onChange={(e) => setMergeName(e.target.value)}
                            placeholder="e.g. Merged Analysis"
                            required
                            autoFocus
                        />
                    </div>
                </div>

                <Select
                    label="Gene Handling"
                    value={mergeJoin}
                    onChange={(e) => setMergeJoin(e.target.value as 'inner' | 'outer')}
                    description="Choose how to handle genes that don't appear in all datasets"
                    containerClassName="u-mb-6"
                >
                    <option value="inner">Intersection (only common genes)</option>
                    <option value="outer">Union (all genes, fill missing with 0)</option>
                </Select>

                <div className="u-flex-gap-4">
                    <Button type="submit" disabled={isLoading} isLoading={isLoading} className="u-flex-1">
                        Merge Projects
                    </Button>
                    <Button
                        type="button"
                        variant="secondary"
                        className="u-flex-1"
                        onClick={onCancel}
                    >
                        Cancel
                    </Button>
                </div>
            </form>
        </Card>
    )
}
