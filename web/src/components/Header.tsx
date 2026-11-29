import { ChevronDown, LogOut, Menu } from 'lucide-react'
import { ThemeToggle } from './ui/ThemeToggle'

interface HeaderProps {
  title: string
  eyebrow?: string
  onMenuClick?: () => void
  menuOpen?: boolean
  admin?: boolean
  displayName?: string
  onLogout?: () => void
}

export function Header({ title, eyebrow = 'ATHLETE WORKSPACE', onMenuClick, menuOpen = false, admin = false, displayName, onLogout }: HeaderProps) {
  return (
    <header className="topbar">
      <button className="icon-button mobile-menu" aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} aria-controls="primary-navigation" aria-expanded={menuOpen} onClick={onMenuClick}><Menu size={19} /></button>
      <div className="topbar-title">
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
      </div>
      <div className="topbar-actions">
        <ThemeToggle />
        <div className="profile-chip"><div className="avatar">{admin ? 'AD' : 'AL'}</div><span>{displayName ?? (admin ? 'Administrator' : 'Athlete')}</span><ChevronDown size={14} /></div>
        <button className="logout-button" onClick={onLogout}><LogOut size={15} /><span>Log out</span></button>
      </div>
    </header>
  )
}
