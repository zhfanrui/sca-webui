import React from 'react'
import Plotly from 'react-plotly.js'

interface UMAPPlotProps {
  data: any[]
  layout?: any
  config?: any
  style?: React.CSSProperties
  className?: string
  useResizeHandler?: boolean
  onSelected?: (selectedPoints: any[]) => void
}

export default function UMAPPlot({
  data,
  layout = {},
  config = {},
  style,
  className,
  useResizeHandler = true,
  onSelected,
}: UMAPPlotProps) {
  const triggerBuiltInToImage = (gd: any, format: 'png' | 'svg', filename: string) => {
    const cameraBtn = gd?.querySelector?.(
      '.modebar-btn[data-title="Download plot as a png"]',
    ) as HTMLAnchorElement | null
    if (!cameraBtn) throw new Error('Built-in toImage button not found')

    const ctx = gd?._context || {}
    const oldOptions = { ...(ctx.toImageButtonOptions || {}) }
    const renderedWidth = Number(gd?._fullLayout?.width || gd?.clientWidth || 0)
    const renderedHeight = Number(gd?._fullLayout?.height || gd?.clientHeight || 0)

    ctx.toImageButtonOptions = {
      ...oldOptions,
      format,
      filename,
      scale: format === 'png' ? 300 / 96 : 1,
    }

    // Preserve current on-screen aspect/layout by exporting from current rendered size.
    if (Number.isFinite(renderedWidth) && renderedWidth > 0) ctx.toImageButtonOptions.width = renderedWidth
    else delete ctx.toImageButtonOptions.width

    if (Number.isFinite(renderedHeight) && renderedHeight > 0) ctx.toImageButtonOptions.height = renderedHeight
    else delete ctx.toImageButtonOptions.height

    cameraBtn.click()
    setTimeout(() => {
      ctx.toImageButtonOptions = oldOptions
    }, 0)
  }

  const exportPng300Button = {
    name: 'Export PNG 300DPI',
    title: 'Export PNG (300 DPI)',
    icon: {
      width: 500,
      height: 500,
      path: 'M250 55l140 120h-90v150h-100V175h-90zM95 305h310v120H95z',
    },
    click: async (gd: any) => {
      try {
        triggerBuiltInToImage(gd, 'png', 'plot_300dpi')
      } catch (e) {
        console.error('Failed to export PNG:', e)
      }
    },
  }

  const exportSvgButton = {
    name: 'Export SVG',
    title: 'Export SVG',
    icon: {
      width: 500,
      height: 500,
      path: 'M85 95h330v310H85zM130 140v220h240V140zM170 250l45-65 40 52 35-45 40 58',
    },
    click: async (gd: any) => {
      try {
        triggerBuiltInToImage(gd, 'svg', 'plot')
      } catch (e) {
        console.error('Failed to export SVG:', e)
      }
    },
  }

  const defaultLayout = {
    autosize: true,
    margin: { l: 40, r: 40, t: 40, b: 40 },
    hovermode: 'closest',
    ...layout,
  }

  const defaultConfig = {
    displayModeBar: true,
    displaylogo: false,
    modeBarButtonsToRemove: ['lasso2d', 'select2d'],
    toImageButtonOptions: {
      format: 'png',
      filename: 'plot_300dpi',
      scale: 300 / 96,
    },
    modeBarButtonsToAdd: [exportPng300Button, exportSvgButton],
    ...config,
  }

  const handleSelected = (event: any) => {
    if (onSelected && event?.points) {
      onSelected(event.points)
    }
  }

  return (
    <Plotly
      data={data}
      layout={defaultLayout}
      config={defaultConfig}
      style={style || { width: '100%', height: '100%' }}
      className={className}
      onSelected={handleSelected}
      useResizeHandler={useResizeHandler}
    />
  )
}
