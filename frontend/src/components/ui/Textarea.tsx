import React from 'react';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
    label: React.ReactNode;
    description?: React.ReactNode;
    error?: string;
    containerClassName?: string;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
    ({ label, description, error, containerClassName, ...props }, ref) => {
        const textareaId = React.useId();
        return (
            <div className={`form-group ${containerClassName || ''}`}>
                <label htmlFor={textareaId}>{label}</label>
                <textarea
                    id={textareaId}
                    ref={ref}
                    className={error ? 'error' : ''}
                    {...props}
                />
                {description && <p className="u-text-muted u-mt-0 u-mb-2">{description}</p>}
                {error && <p className="u-text-danger u-mt-1">{error}</p>}
            </div>
        );
    }
);

Textarea.displayName = 'Textarea';

export { Textarea };
