import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'

export interface TabItem { id: string; label: string; content: ReactNode }
export function Tabs({ items, initialTab }: { items: TabItem[]; initialTab?: string }) {
  const id = useId()
  const [active, setActive] = useState(initialTab ?? items[0]?.id ?? '')
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const targetIndex = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length
    const target = items[targetIndex]
    setActive(target.id)
    document.getElementById(`${id}-tab-${target.id}`)?.focus()
  }
  return <div className="ui-tabs"><div role="tablist" aria-label="Sections" className="ui-tab-list">{items.map((item, index) => <button key={item.id} id={`${id}-tab-${item.id}`} type="button" role="tab" aria-selected={active === item.id} aria-controls={`${id}-panel-${item.id}`} tabIndex={active === item.id ? 0 : -1} onClick={() => setActive(item.id)} onKeyDown={(event) => onKeyDown(event, index)}>{item.label}</button>)}</div>{items.map((item) => <div key={item.id} id={`${id}-panel-${item.id}`} role="tabpanel" aria-labelledby={`${id}-tab-${item.id}`} hidden={active !== item.id} className="ui-tab-panel">{item.content}</div>)}</div>
}
