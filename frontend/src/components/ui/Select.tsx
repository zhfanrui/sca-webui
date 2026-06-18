import { SelectHTMLAttributes, ReactNode, forwardRef } from 'react'

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
    label?: ReactNode
    error?: ReactNode
    description?: ReactNode
    fullWidth?: boolean
    size?: 'default' | 'sm'
    containerClassName?: string
    options?: { label: ReactNode; value: string | number }[]
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
    ({ label, error, description, fullWidth = true, size = 'default', containerClassName = '', className = '', options, children, ...props }, ref) => {
        const selectElement = (
            <select
                ref={ref}
                className={[
                    'ui-select',
                    size === 'sm' ? 'ui-select--sm' : '',
                    className
                ].filter(Boolean).join(' ')}
                style={fullWidth ? { width: '100%' } : undefined}
                {...props}
            >
                {options
                    ? options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                            {opt.label}
                        </option>
                    ))
                    : children}
            </select>
        )

        if (!label && !error && !description) {
            return selectElement
        }

        return (
            <div className={`form-group ${containerClassName}`.trim()}>
                {label && <label>{label}</label>}
                {selectElement}
                {description && <p className="u-text-body-sm u-text-muted u-mt-0 u-mb-2">{description}</p>}
                {error && <span className="u-text-body-sm u-text-danger u-mt-1 u-block">{error}</span>}
            </div>
        )
    }
)

Select.displayName = 'Select'
