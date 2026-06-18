import { InputHTMLAttributes, ReactNode } from 'react'

interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'label'> {
    label?: ReactNode
}

export function Checkbox({ label, className, ...props }: CheckboxProps) {
    const finalClass = ['ui-checkbox__item', className].filter(Boolean).join(' ')

    return (
        <label className={finalClass}>
            <input type="checkbox" className="ui-checkbox-control" {...props} />
            {label && <span>{label}</span>}
        </label>
    )
}
