import { LoaderCircle } from 'lucide-react'
import type { ReactNode } from 'react'

export function LoadingState({ label = 'Loading', className = '' }: { label?: string; className?: string }) {
  return <div className={`ui-loading ${className}`} role="status"><LoaderCircle size={19} aria-hidden="true" /><span>{label}</span></div>
}
export function EmptyState({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return <section className="ui-empty"><div className="ui-empty-mark" aria-hidden="true">—</div><h2>{title}</h2><p>{description}</p>{action}</section>
}
