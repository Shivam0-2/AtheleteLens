import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react'

export function Table({ className = '', ...props }: HTMLAttributes<HTMLTableElement>) { return <div className="ui-table-wrap"><table className={`ui-table ${className}`} {...props} /></div> }
export function TableHead(props: HTMLAttributes<HTMLTableSectionElement>) { return <thead {...props} /> }
export function TableBody(props: HTMLAttributes<HTMLTableSectionElement>) { return <tbody {...props} /> }
export function TableRow({ className = '', ...props }: HTMLAttributes<HTMLTableRowElement>) { return <tr className={`ui-table-row ${className}`} {...props} /> }
export function TableHeader({ className = '', ...props }: ThHTMLAttributes<HTMLTableCellElement>) { return <th className={`ui-table-header ${className}`} {...props} /> }
export function TableCell({ className = '', ...props }: TdHTMLAttributes<HTMLTableCellElement>) { return <td className={`ui-table-cell ${className}`} {...props} /> }
