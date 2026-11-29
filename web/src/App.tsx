import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { loginPath, workspacePath, type AccountRole } from './auth/paths'
import { AppShell } from './components/AppShell'
import { EmptyState } from './components/ui/States'
import { Button } from './components/ui/Button'
import { AdminDiagnosticsPage } from './pages/AdminDiagnosticsPage'
import { AssessmentPage } from './pages/AssessmentPage'
import { AuthPage } from './pages/AuthPages'
import { DashboardPage } from './pages/DashboardPage'
import { ExercisesPage } from './pages/ExercisesPage'
import { ResultsPage } from './pages/ResultsPage'

function SessionUnavailable({ onRetry }: { onRetry: () => void }) {
  const { error } = useAuth()
  return <main className="session-unavailable"><EmptyState title="AthleteLens could not verify your session" description={error ?? 'The authentication service is unavailable. Check your connection and retry.'} action={<Button variant="secondary" onClick={onRetry}>Retry session check</Button>} /></main>
}

function RoleLanding() {
  const { user, status, refreshSession } = useAuth()
  if (status === 'loading') return <main className="session-loading"><span role="status">Checking your session…</span></main>
  if (status === 'unavailable') return <SessionUnavailable onRetry={() => { void refreshSession().catch(() => {}) }} />
  return <Navigate to={user ? workspacePath(user.role) : '/login'} replace />
}

function GuestOnly({ children }: { children: ReactNode }) {
  const { user, status } = useAuth()
  if (status === 'loading') return <main className="session-loading"><span role="status">Checking your session…</span></main>
  if (user) return <Navigate to={workspacePath(user.role)} replace />
  return children
}

function RequireRole({ role, children }: { role: AccountRole; children: ReactNode }) {
  const { user, status, refreshSession } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <main className="session-loading"><span role="status">Checking your session…</span></main>
  if (status === 'unavailable') return <SessionUnavailable onRetry={() => { void refreshSession().catch(() => {}) }} />
  if (!user) return <Navigate to={loginPath(role)} state={{ from: location.pathname }} replace />
  if (user.role !== role) return <Navigate to={workspacePath(user.role)} replace />
  return children
}

function AppRoutes() {
  return <Routes>
    <Route path="/" element={<RoleLanding />} />
    <Route path="/login" element={<GuestOnly><AuthPage /></GuestOnly>} />
    <Route path="/register" element={<GuestOnly><AuthPage mode="register" /></GuestOnly>} />
    <Route element={<RequireRole role="athlete"><AppShell /></RequireRole>}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/exercises" element={<ExercisesPage />} />
      <Route path="/assessments/:exercise" element={<AssessmentPage />} />
      <Route path="/results" element={<ResultsPage />} />
      <Route path="/results/:recordId" element={<ResultsPage />} />
    </Route>
    <Route path="/admin/login" element={<GuestOnly><AuthPage admin /></GuestOnly>} />
    <Route element={<RequireRole role="admin"><AppShell admin /></RequireRole>}>
      <Route path="/admin/diagnostics" element={<AdminDiagnosticsPage />} />
    </Route>
    <Route path="*" element={<RoleLanding />} />
  </Routes>
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>
}
