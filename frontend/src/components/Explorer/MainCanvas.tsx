import { useEffect, useState, useRef } from 'react'
import { useProjectStore } from '../../stores/projectStore'
import Plot from '../Plots/UMAPPlot'
interface MainCanvasProps {
    availableEmbeddings: string[]
}
export default function MainCanvas({ }: MainCanvasProps) {
    const { getPlotData, activeFilters, plotSettings, fetchExplorerData, currentProject } = useProjectStore()
    const [plotData, setPlotData] = useState<any>(null)
    const [totalCells, setTotalCells] = useState<number | null>(null)
    const [plottedCells, setPlottedCells] = useState<number | null>(null)
    // We use a ref to track if this is the initial mount load.
    // In development, StrictMode fires effects twice on mount.
    // We want to avoid duplicate initial fetches.
    const didMountLoad = useRef(false)
    const lastSettings = useRef<string>('')
    // Reset local cache and reload explorer metadata when project changes
    useEffect(() => {
        didMountLoad.current = false
        lastSettings.current = ''
        setPlotData(null)
        setTotalCells(null)
        setPlottedCells(null)
        fetchExplorerData()
    }, [currentProject?.id])
    // Load plot when embedding, color or filters change
    useEffect(() => {
        if (!plotSettings.embedding) return
        // Create a key to detect if settings actually changed
        // We include activeFilters here so it re-renders locally when filters change
        const settingsKey = `${plotSettings.embedding}-${plotSettings.colorBy}-${JSON.stringify(activeFilters)}`
        // If it's the mount load, we use a simple ref check
        if (!didMountLoad.current) {
            didMountLoad.current = true
            lastSettings.current = settingsKey
            loadPlot(settingsKey)
            return
        }
        // For subsequent runs, we check if settings actually changed
        // This handles the case where other store updates trigger a re-render
        if (settingsKey !== lastSettings.current) {
            lastSettings.current = settingsKey
            loadPlot(settingsKey)
        }
    }, [plotSettings.embedding, plotSettings.colorBy, activeFilters])
    const loadPlot = async (_settingsKey: string) => {
        setPlotData(null)
        setTotalCells(null)
        setPlottedCells(null)
        const data = await getPlotData(plotSettings.embedding, { color_by: plotSettings.colorBy || undefined })
        if (data) {
            setPlotData(data)
            setTotalCells(data.total_cells ?? null)
            setPlottedCells(data.plotted_cells ?? null)
        }
    }
    const handleSelected = (points: any[]) => {
        console.log('Selected cells:', points)
    }
    return (
        <div className="ui-main-pane">
            <div className="plot-container ui-plot-pane">
                {plotData ? (
                    <>
                        <Plot
                            data={plotData.data}
                            layout={plotData.layout}
                            onSelected={handleSelected}
                            config={{
                                responsive: true,
                                displayModeBar: true,
                            }}
                            className="u-full-size"
                            useResizeHandler={true}
                        />
                        {plottedCells && totalCells && plottedCells < totalCells && (
                            <div className="ui-overlay-badge">
                                Downsampled: {plottedCells.toLocaleString()} / {totalCells.toLocaleString()} cells
                            </div>
                        )}
                    </>
                ) : (
                    <div className="ui-empty-state">
                        <p>Loading {plotSettings.embedding.toUpperCase()}...</p>
                    </div>
                )}
            </div>
        </div>
    )
}
