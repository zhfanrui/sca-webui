import React, { ReactNode } from 'react'

export interface ListItemProps {
    title?: ReactNode
    subtle?: ReactNode
    note?: ReactNode
    action?: ReactNode
    icon?: ReactNode
    children?: ReactNode
    className?: string
    variant?: 'default' | 'orderable' | 'success' | 'selectable'
    selected?: boolean
    onClick?: () => void
}

export interface ListContainerProps {
    children?: ReactNode
    className?: string
    variant?: 'default' | 'success'
}

export const ListContainer: React.FC<ListContainerProps> = ({
    children,
    className = '',
    variant = 'default',
}) => {
    const classes = [
        'ui-list-container',
        variant !== 'default' ? `ui-list-container--${variant}` : '',
        className,
    ].filter(Boolean).join(' ')

    return <div className={classes}>{children}</div>
}

/**
 * A reusable list item component for consistent layouts in lists.
 * Supports title/subtle/note patterns or custom children.
 */
export const ListItem: React.FC<ListItemProps> = ({
    title,
    subtle,
    note,
    action,
    icon,
    children,
    className = '',
    variant = 'default',
    selected = false,
    onClick
}) => {
    const classes = [
        'ui-list-item',
        variant !== 'default' ? `ui-list-item--${variant}` : '',
        selected ? 'is-selected' : '',
        onClick ? 'is-clickable' : '',
        className
    ].filter(Boolean).join(' ')

    return (
        <div className={classes} onClick={onClick}>
            {icon && <div className="ui-list-item__icon">{icon}</div>}
            <div className="u-flex-1">
                {children || (
                    <>
                        {title && <div className="ui-list-item__title">{title}</div>}
                        {subtle && <div className="ui-list-item__subtle">{subtle}</div>}
                        {note && <div className="ui-list-item__note">{note}</div>}
                    </>
                )}
            </div>
            {action && <div className="ui-list-item__action">{action}</div>}
        </div>
    )
}
