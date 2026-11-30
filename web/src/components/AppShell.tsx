import { useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { Header } from './Header'
import { Sidebar } from './Sidebar'
import { Breadcrumbs, PageContainer } from './layout/PageContainer'

const titles: Record<string, { title: string; eyebrow?: string }> = {
  '/dashboard': { title: 'Your performance overview' },
  '/profile': { title: 'Your athlete profile' },
  '/exercises': { title: 'Assessment library' },
  '/results': { title: 'Assessment results' },
  '/coach': { title: 'AI Coach' },
}

export function AppShell({ admin = false }: { admin?: boolean }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const title = admin ? 'System diagnostics' : location.pathname.startsWith('/results') ? 'Assessment results' : titles[location.pathname]?.title ?? 'Assessment setup'

  async function signOut() {
    setLogoutError(null)
    try {
      await logout()
      navigate(admin ? '/admin/login' : '/login', { replace: true })
    } catch (cause) {
      setLogoutError(cause instanceof Error ? cause.message : 'Could not end the server session. Please try again.')
    }
  }

  const isFoundationScreen = admin || location.pathname === '/dashboard' || location.pathname === '/profile' || location.pathname === '/exercises' || location.pathname === '/coach' || location.pathname.startsWith('/assessments/') || location.pathname.startsWith('/results')
  const crumb = admin ? location.pathname.startsWith('/admin/athletes') ? 'Athletes' : location.pathname.startsWith('/admin/assessments') ? 'Assessments' : location.pathname === '/admin/diagnostics' ? 'Diagnostics' : 'Overview' : location.pathname === '/dashboard' ? 'Overview' : location.pathname === '/profile' ? 'Profile' : location.pathname === '/coach' ? 'AI Coach' : location.pathname.startsWith('/results') ? 'Results' : location.pathname.startsWith('/assessments') ? 'Assessment' : 'Assessments'
  return (
    <div className={`app-layout foundation-shell ${admin ? 'admin-layout' : 'athlete-layout'}`}>
      <Sidebar admin={admin} open={menuOpen} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <main className="main-area">
        <Header title={title} eyebrow={admin ? 'ADMIN CONSOLE' : undefined} admin={admin} displayName={user?.email} onLogout={signOut} menuOpen={menuOpen} onMenuClick={() => setMenuOpen((value) => !value)} />
        {admin && <div className="admin-banner"><ShieldCheck size={16} /> Administrator access is verified by the backend for each protected request.</div>}
        {logoutError && <div className="form-error logout-error" role="alert">{logoutError}</div>}
        <PageContainer className={`page-content ${isFoundationScreen ? '' : 'page-content--legacy'}`}>
          <Breadcrumbs items={[{ label: admin ? 'Admin' : 'Athlete workspace', href: admin ? '/admin' : '/dashboard' }, { label: crumb }]} />
          <Outlet />
        </PageContainer>
      </main>
    </div>
  )
}

export function AthleteLayout() { return <AppShell /> }
export function AdminLayout() { return <AppShell admin /> }
