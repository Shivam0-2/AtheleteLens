import type { HTMLAttributes } from 'react'

export function Badge({ tone = 'neutral', className = '', ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'success' | 'warning' | 'error' }) {
  return <span className={`ui-badge ui-badge--${tone} ${className}`} {...props} />
}
