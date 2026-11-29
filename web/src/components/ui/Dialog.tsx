import { useEffect, useRef, type ReactNode } from 'react'

export function Dialog({ open, onOpenChange, title, description, children, sheet = false }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode; sheet?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (open && !element.open) element.showModal()
    if (!open && element.open) element.close()
  }, [open])
  return <dialog ref={ref} className={`ui-dialog ${sheet ? 'ui-dialog--sheet' : ''}`} aria-labelledby="ui-dialog-title"
    onCancel={(event) => { event.preventDefault(); onOpenChange(false) }}
    onClose={() => onOpenChange(false)}
    onClick={(event) => { if (event.target === event.currentTarget) onOpenChange(false) }}>
    <div className="ui-dialog-panel"><header><div><h2 id="ui-dialog-title">{title}</h2>{description && <p>{description}</p>}</div><button type="button" className="ui-icon-button" aria-label="Close dialog" onClick={() => onOpenChange(false)}>×</button></header>{children}</div>
  </dialog>
}
