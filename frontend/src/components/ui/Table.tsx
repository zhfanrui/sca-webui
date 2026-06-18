import type { HTMLAttributes, TableHTMLAttributes, ThHTMLAttributes, TdHTMLAttributes } from 'react'

type TableSectionProps = HTMLAttributes<HTMLTableSectionElement>
type TableRowProps = HTMLAttributes<HTMLTableRowElement>
type TableHeadCellProps = ThHTMLAttributes<HTMLTableCellElement>
type TableCellProps = TdHTMLAttributes<HTMLTableCellElement>

export function TableWrap({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
    return <div className={['ui-table__wrap', className].filter(Boolean).join(' ')} {...props} />
}

export function Table({ className = '', ...props }: TableHTMLAttributes<HTMLTableElement>) {
    return <table className={['ui-table', className].filter(Boolean).join(' ')} {...props} />
}

export function TableHead({ className = '', ...props }: TableSectionProps) {
    return <thead className={className} {...props} />
}

export function TableBody({ className = '', ...props }: TableSectionProps) {
    return <tbody className={className} {...props} />
}

export function TableRow({ className = '', ...props }: TableRowProps) {
    return <tr className={className} {...props} />
}

export function TableHeadCell({ className = '', ...props }: TableHeadCellProps) {
    return <th className={className} {...props} />
}

export function TableCell({ className = '', ...props }: TableCellProps) {
    return <td className={className} {...props} />
}
