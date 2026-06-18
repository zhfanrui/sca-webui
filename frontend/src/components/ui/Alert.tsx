import { HTMLAttributes } from 'react'

interface AlertProps extends HTMLAttributes<HTMLDivElement> {
    variant?: 'error' | 'info' | 'warning' | 'success' // Mapping to available styles (error, info natively, we might add others if needed)
}

export function Alert({ variant = 'info', className, children, ...props }: AlertProps) {
    const baseClass = 'ui-alert'
    const variantClass = `ui-alert--${variant}`
    const finalClassName = [baseClass, variantClass, className].filter(Boolean).join(' ')

    return (
        <div className={finalClassName} {...props}>
            {children}
        </div>
    )
}
