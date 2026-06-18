import { HTMLAttributes, ReactNode } from 'react'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
    variant?: 'base' | 'white' | 'success' | 'info' | 'accent-light' | 'accent-primary'
    animated?: boolean
}

export function Card({
    variant = 'base',
    animated = false,
    className,
    children,
    ...props
}: CardProps) {
    const baseClass = 'ui-card'
    const variantClass = variant === 'base' ? '' : `ui-card--${variant}`
    const animatedClass = animated ? 'ui-fade-in' : ''

    const finalClassName = [baseClass, variantClass, animatedClass, className].filter(Boolean).join(' ')

    return (
        <div className={finalClassName} {...props}>
            {children}
        </div>
    )
}

interface CardHeaderProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
    title?: ReactNode
    subtitle?: ReactNode
}

export function CardHeader({ title, subtitle, className, children, ...props }: CardHeaderProps) {
    const finalClassName = ['ui-card__header-row', className].filter(Boolean).join(' ')
    return (
        <div className={finalClassName} {...props}>
            <div>
                {title && <h3 className="u-m-0">{title}</h3>}
                {subtitle && <div className="u-text-muted">{subtitle}</div>}
            </div>
            {children && <div>{children}</div>}
        </div>
    )
}
