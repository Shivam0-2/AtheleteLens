import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthContext'
import { athleteProfilePath, loginPath, workspacePath, type AccountRole } from './auth/paths'
import { getAthleteProfileCompletion } from './api/client'
import { AppShell } from './components/AppShell'
import { EmptyState } from './components/ui/States'
import { Button } from './components/ui/Button'
import { AdminDiagnosticsPage } from './pages/AdminDiagnosticsPage'
import { AdminDashboardPage } from './pages/AdminDashboardPage'
import { AdminAthletesPage } from './pages/AdminAthletesPage'
import { AdminAthleteDetailPage } from './pages/AdminAthleteDetailPage'
import { AdminAssessmentsPage } from './pages/AdminAssessmentsPage'
import { AdminAssessmentDetailPage } from './pages/AdminAssessmentDetailPage'
import { AthleteProfilePage } from './pages/AthleteProfilePage'
import { AssessmentPage } from './pages/AssessmentPage'
import { AuthPage } from './pages/AuthPages'
import { DashboardPage } from './pages/DashboardPage'
import { ExercisesPage } from './pages/ExercisesPage'
import { ResultsPage } from './pages/ResultsPage'
import { CoachPage } from './pages/CoachPage'

function AthleteProfileGate() {
  const [completion, setCompletion] = useState<Awaited<ReturnType<typeof getAthleteProfileCompletion>> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    getAthleteProfileCompletion().then((value) => { if (active) setCompletion(value) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not check profile completion.') })
    return () => { active = false }
  }, [retry])
  if (error) return <main className="session-unavailable"><EmptyState title="Profile status is unavailable" description={error} action={<Button variant="secondary" onClick={() => { setError(null); setCompletion(null); setRetry((value) => value + 1) }}>Retry profile check</Button>} /></main>
  if (!completion) return <main className="session-loading"><span role="status">Checking athlete profile…</span></main>
  if (!completion.is_complete) return <Navigate to={athleteProfilePath(completion.is_complete)} replace />
  return <Outlet />
}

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
    <Route path="/login" element={<AuthPage />} />
    <Route path="/register" element={<AuthPage mode="register" />} />
    <Route element={<RequireRole role="athlete"><Outlet /></RequireRole>}>
      <Route element={<AthleteProfileGate />}>
        <Route element={<AppShell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/exercises" element={<ExercisesPage />} />
          <Route path="/assessments/:exercise" element={<AssessmentPage />} />
          <Route path="/results" element={<ResultsPage />} />
          <Route path="/results/:recordId" element={<ResultsPage />} />
          <Route path="/coach" element={<CoachPage />} />
        </Route>
      </Route>
      <Route element={<AppShell />}><Route path="/profile" element={<AthleteProfilePage />} /></Route>
      <Route path="/onboarding/profile" element={<AthleteProfilePage onboarding />} />
    </Route>
    <Route path="/admin/login" element={<AuthPage admin />} />
    <Route element={<RequireRole role="admin"><AppShell admin /></RequireRole>}>
      <Route path="/admin" element={<AdminDashboardPage />} />
      <Route path="/admin/athletes" element={<AdminAthletesPage />} />
      <Route path="/admin/athletes/:athleteId" element={<AdminAthleteDetailPage />} />
      <Route path="/admin/assessments" element={<AdminAssessmentsPage />} />
      <Route path="/admin/assessments/:assessmentId" element={<AdminAssessmentDetailPage />} />
      <Route path="/admin/diagnostics" element={<AdminDiagnosticsPage />} />
    </Route>
    <Route path="*" element={<RoleLanding />} />
  </Routes>
}

export default function App() {
  return <AuthProvider><AppRoutes /></AuthProvider>
}
