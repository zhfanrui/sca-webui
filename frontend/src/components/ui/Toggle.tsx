import { InputHTMLAttributes, ReactNode } from 'react'

export interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'label' | 'size'> {
    label?: ReactNode
    error?: ReactNode
    trueLabel?: ReactNode
    falseLabel?: ReactNode
    description?: ReactNode
    fullWidth?: boolean
    size?: 'default' | 'sm'
    containerClassName?: string
    equalWidth?: boolean
}

export function Toggle({
    label,
    trueLabel = 'On',
    falseLabel = 'Off',
    error,
    description,
    fullWidth = false,
    size = 'default',
    className,
    containerClassName = '',
    equalWidth = false,
    ...props
}: ToggleProps) {
    const toggleGroupClass = [
        'ui-toggle-group',
        'ui-toggle-group--single',
        equalWidth ? 'u-w-full' : '',
        className,
    ].filter(Boolean).join(' ')
    const leftBtnClass = ['ui-toggle', size === 'sm' ? 'ui-toggle--sm' : '', !props.checked ? 'is-active' : ''].filter(Boolean).join(' ')
    const rightBtnClass = ['ui-toggle', size === 'sm' ? 'ui-toggle--sm' : '', props.checked ? 'is-active' : ''].filter(Boolean).join(' ')

    const toggleElement = (
        <div className={toggleGroupClass} style={fullWidth ? { width: '100%' } : undefined}>
            <button
                type="button"
                className={leftBtnClass}
                onClick={(e) => {
                    e.preventDefault()
                    if (props.checked && props.onChange) {
                        props.onChange({
                            target: { type: 'checkbox', checked: false, name: props.name, value: props.value },
                            currentTarget: { type: 'checkbox', checked: false, name: props.name, value: props.value }
                        } as any)
                    }
                }}
            >
                {falseLabel}
            </button>
            <button
                type="button"
                className={rightBtnClass}
                onClick={(e) => {
                    e.preventDefault()
                    if (!props.checked && props.onChange) {
                        props.onChange({
                            target: { type: 'checkbox', checked: true, name: props.name, value: props.value },
                            currentTarget: { type: 'checkbox', checked: true, name: props.name, value: props.value }
                        } as any)
                    }
                }}
            >
                {trueLabel}
            </button>
        </div>
    )

    if (!label && !error && !description) {
        if (!containerClassName) return toggleElement
        return <div className={containerClassName}>{toggleElement}</div>
    }

    return (
        <div className={`form-group ${containerClassName}`.trim()}>
            {label && <label>{label}</label>}
            {toggleElement}
            {description && <p className="u-text-body-sm u-text-muted u-mt-0 u-mb-2">{description}</p>}
            {error && <span className="u-text-body-sm u-text-danger u-mt-1 u-block">{error}</span>}
        </div>
    )
}
