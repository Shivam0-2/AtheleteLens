import type { ReactNode } from 'react'
import { Activity } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ThemeToggle } from '../ui/ThemeToggle'

export function PublicLayout({ children }: { children: ReactNode }) {
  return <div className="public-layout"><header className="public-header"><Link className="public-brand" to="/" aria-label="AthleteLens home"><span><Activity size={18} /></span>AthleteLens</Link><ThemeToggle /></header><main className="public-main">{children}</main><footer className="public-footer">A preliminary movement assessment prototype · Not a substitute for professional evaluation</footer></div>
}
