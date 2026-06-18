import { HTMLAttributes } from 'react'

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
    variant?: 'success' | 'warning' | 'info' | 'neutral'
    compact?: boolean
}

export function Badge({ variant = 'neutral', compact = false, className, children, ...props }: BadgeProps) {
    const baseClass = 'ui-tag'
    const variantClass = `ui-tag--${variant}`
    const compactClass = compact ? 'ui-tag--compact' : ''
    const statusClass = !compact ? 'ui-tag--status' : ''

    const finalClassName = [baseClass, statusClass, variantClass, compactClass, className].filter(Boolean).join(' ')

    return (
        <span className={finalClassName} {...props}>
            {children}
        </span>
    )
}

// Helper components based on specific domains
export function StatusBadge({ status }: { status: string }) {
    if (!status) return <Badge variant="neutral">Unknown</Badge>
    if (status === 'completed') return <Badge variant="success">{status}</Badge>
    if (status === 'created') return <Badge variant="info">{status}</Badge>
    return <Badge variant="warning">{status}</Badge>
}

export function SpeciesBadge({ species }: { species?: string }) {
    if (species === 'human') return <Badge variant="info">Human</Badge>
    if (species === 'mouse') return <Badge variant="warning">Mouse</Badge>
    return <Badge variant="neutral">Unknown</Badge>
}

export function ModalityBadge({ modality }: { modality?: string }) {
    if (modality === 'spatial') return <Badge variant="warning">Spatial</Badge>
    if (modality) return <Badge variant="info">Single-cell</Badge>
    return <Badge variant="neutral">Unknown</Badge>
}
