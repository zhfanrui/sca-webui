import React, { useState, useEffect } from 'react'
import { Card, CardHeader } from '../ui/Card'
import { Button } from '../ui/Button'
import { Alert } from '../ui/Alert'
import { Input } from '../ui/Input'
import { Textarea } from '../ui/Textarea'

export interface GlobalSettingsData {
    scan_directories: string[]
    default_browse_directory: string
    plot_max_points: number
    explorer_max_points: number
    annotation_marker_top_n_default: number
    annotation_neighbors_default: number
    results_table_top_n_default: number
}

interface GlobalSettingsCardProps {
    onSettingsSaved?: () => void
}

export function GlobalSettingsCard({ onSettingsSaved }: GlobalSettingsCardProps) {
    const [settingsLoading, setSettingsLoading] = useState(false)
    const [settingsSaving, setSettingsSaving] = useState(false)
    const [settingsError, setSettingsError] = useState<string | null>(null)

    const [settingsForm, setSettingsForm] = useState<GlobalSettingsData>({
        scan_directories: [],
        default_browse_directory: '',
        plot_max_points: 10000,
        explorer_max_points: 10000,
        annotation_marker_top_n_default: 30,
        annotation_neighbors_default: 3,
        results_table_top_n_default: 20,
    })
    const [scanDirsText, setScanDirsText] = useState('')

    const fetchGlobalSettings = async () => {
        setSettingsLoading(true)
        setSettingsError(null)

        try {
            const response = await fetch('/api/settings')
            if (!response.ok) throw new Error('Failed to load global settings')

            const data = await response.json()
            setSettingsForm(data)
            setScanDirsText((data.scan_directories || []).join('\n'))
        } catch (error) {
            setSettingsError((error as Error).message)
        } finally {
            setSettingsLoading(false)
        }
    }

    useEffect(() => {
        fetchGlobalSettings()
    }, [])

    const handleSaveSettings = async (e: React.FormEvent) => {
        e.preventDefault()
        setSettingsSaving(true)
        setSettingsError(null)

        try {
            const payload: GlobalSettingsData = {
                ...settingsForm,
                scan_directories: scanDirsText
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
            }

            if (!payload.default_browse_directory && payload.scan_directories.length > 0) {
                payload.default_browse_directory = payload.scan_directories[0]
            }

            const response = await fetch('/api/settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })

            if (!response.ok) {
                const text = await response.text()
                throw new Error(text || 'Failed to save settings')
            }

            const saved = await response.json()
            setSettingsForm(saved)
            setScanDirsText((saved.scan_directories || []).join('\n'))

            if (onSettingsSaved) onSettingsSaved()
        } catch (error) {
            setSettingsError((error as Error).message)
        } finally {
            setSettingsSaving(false)
        }
    }

    return (
        <Card variant="accent-light" animated>
            <CardHeader
                title="Global Settings"
                subtitle="Configure file scan directories and shared defaults."
            />

            {settingsLoading ? (
                <p>Loading settings...</p>
            ) : (
                <form onSubmit={handleSaveSettings}>
                    <Textarea
                        label="Scan Directories (one per line)"
                        rows={5}
                        value={scanDirsText}
                        onChange={(e) => setScanDirsText(e.target.value)}
                        placeholder="/path/to/data&#10;/another/path"
                        className="u-font-mono"
                        containerClassName="u-mb-4"
                    />

                    <Input
                        label="Default Browse Directory"
                        type="text"
                        value={settingsForm.default_browse_directory || ''}
                        onChange={(e) =>
                            setSettingsForm((prev) => ({
                                ...prev,
                                default_browse_directory: e.target.value,
                            }))
                        }
                        placeholder="/path/to/default"
                        containerClassName="u-mb-4"
                    />

                    <div className="u-grid-autofit-220 u-gap-4 u-mb-4">
                        <Input
                            label="Plot Max Points"
                            type="number"
                            min={1000}
                            value={settingsForm.plot_max_points}
                            onChange={(e) =>
                                setSettingsForm((prev) => ({
                                    ...prev,
                                    plot_max_points: Number.parseInt(e.target.value || '10000', 10),
                                }))
                            }
                        />

                        <Input
                            label="Explorer Max Points"
                            type="number"
                            min={1000}
                            value={settingsForm.explorer_max_points}
                            onChange={(e) =>
                                setSettingsForm((prev) => ({
                                    ...prev,
                                    explorer_max_points: Number.parseInt(e.target.value || '10000', 10),
                                }))
                            }
                        />

                        <Input
                            label="Annotation Marker Top N (default)"
                            type="number"
                            min={1}
                            value={settingsForm.annotation_marker_top_n_default}
                            onChange={(e) =>
                                setSettingsForm((prev) => ({
                                    ...prev,
                                    annotation_marker_top_n_default: Number.parseInt(
                                        e.target.value || '30',
                                        10,
                                    ),
                                }))
                            }
                        />

                        <Input
                            label="Annotation Neighbors (default)"
                            type="number"
                            min={1}
                            max={20}
                            value={settingsForm.annotation_neighbors_default}
                            onChange={(e) =>
                                setSettingsForm((prev) => ({
                                    ...prev,
                                    annotation_neighbors_default: Number.parseInt(
                                        e.target.value || '3',
                                        10,
                                    ),
                                }))
                            }
                        />

                        <Input
                            label="Results Table Top N (default)"
                            type="number"
                            min={1}
                            max={200}
                            value={settingsForm.results_table_top_n_default}
                            onChange={(e) =>
                                setSettingsForm((prev) => ({
                                    ...prev,
                                    results_table_top_n_default: Number.parseInt(
                                        e.target.value || '20',
                                        10,
                                    ),
                                }))
                            }
                        />
                    </div>

                    {settingsError && <Alert variant="error" className="u-mb-4">{settingsError}</Alert>}

                    <div className="u-flex-gap-4">
                        <Button type="submit" disabled={settingsSaving} className="u-flex-1" isLoading={settingsSaving}>
                            Save Settings
                        </Button>
                        <Button
                            type="button"
                            variant="secondary"
                            className="u-flex-1"
                            onClick={fetchGlobalSettings}
                        >
                            Reload
                        </Button>
                    </div>
                </form>
            )}
        </Card>
    )
}
