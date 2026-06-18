import { InputHTMLAttributes, ReactNode, forwardRef } from 'react'

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
    label?: ReactNode
    error?: ReactNode
    description?: ReactNode
    fullWidth?: boolean
    size?: 'default' | 'sm'
    containerClassName?: string
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
    ({ label, error, description, fullWidth = true, size = 'default', containerClassName = '', className = '', ...props }, ref) => {
        const inputElement = (
            <input
                ref={ref}
                className={[
                    'ui-input',
                    size === 'sm' ? 'ui-input--sm' : '',
                    className
                ].filter(Boolean).join(' ')}
                style={fullWidth ? { width: '100%' } : undefined}
                {...props}
            />
        )

        if (!label && !error && !description) {
            return inputElement
        }

        return (
            <div className={`form-group ${containerClassName}`.trim()}>
                {label && <label>{label}</label>}
                {inputElement}
                {description && <p className="u-text-body-sm u-text-muted u-mt-0 u-mb-2">{description}</p>}
                {error && <span className="u-text-body-sm u-text-danger u-mt-1 u-block">{error}</span>}
            </div>
        )
    }
)

Input.displayName = 'Input'
