import { ButtonHTMLAttributes } from 'react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: 'primary' | 'secondary' | 'danger'
    size?: 'default' | 'sm'
    block?: boolean
    isLoading?: boolean
}

export function Button({
    variant = 'primary',
    size = 'default',
    block = false,
    isLoading = false,
    className,
    children,
    disabled,
    ...props
}: ButtonProps) {
    const baseClass = 'ui-btn'
    const variantClass = variant === 'primary' ? '' : `ui-btn--${variant}`
    const sizeClass = size === 'sm' ? 'ui-btn--sm' : ''
    const blockClass = block ? 'ui-btn--block u-w-full' : ''

    const finalClassName = [baseClass, variantClass, sizeClass, blockClass, className].filter(Boolean).join(' ')

    return (
        <button
            className={finalClassName}
            disabled={disabled || isLoading}
            {...props}
        >
            {isLoading ? (
                <>
                    <span className="ui-spinner"></span> Loading...
                </>
            ) : (
                children
            )}
        </button>
    )
}
