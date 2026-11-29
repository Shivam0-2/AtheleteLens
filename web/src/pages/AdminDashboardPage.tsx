import { useEffect, useState } from 'react'
import { Activity, ArrowRight, Server, FileClock, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getAdminOverview } from '../api/client'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState, LoadingState } from '../components/ui/States'
import { PageHeading } from '../components/layout/PageContainer'
import type { AdminOverview } from '../types'
import { dateTime, displayValue, exerciseName } from './adminUtils'

export function AdminDashboardPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  function load() {
    setLoading(true)
    setError(null)
    getAdminOverview().then(setOverview).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Admin overview is unavailable.')).finally(() => setLoading(false))
  }
  useEffect(load, [])

  return <div className="page-stack admin-workspace">
    <PageHeading eyebrow="ADMIN WORKSPACE" title="Performance administration" description="A live view of registered athlete accounts and assessment activity returned by the backend." actions={<Badge tone="success">Admin session</Badge>} />
    {loading && <LoadingState label="Loading current backend data…" />}
    {error && <EmptyState title="Overview is unavailable" description={error} action={<Button variant="secondary" onClick={load}>Retry</Button>} />}
    {overview && <>
      <section className="admin-metric-grid" aria-label="Athlete and assessment totals">
        <Card className="admin-metric"><Users size={18} /><span>Registered athletes</span><strong>{overview.total_athletes}</strong><small>Accounts with athlete role</small></Card>
        <Card className="admin-metric"><FileClock size={18} /><span>Total assessments</span><strong>{overview.total_assessments}</strong><small>Includes legacy records</small></Card>
        <Card className="admin-metric"><Activity size={18} /><span>Assessment protocols</span><strong>{overview.assessment_breakdown.filter((item) => item.count > 0).length}</strong><small>With at least one stored record</small></Card>
        <Card className="admin-metric"><Server size={18} /><span>Database</span><strong className="admin-status-text">{overview.system_status.database}</strong><small>Reported by successful query</small></Card>
      </section>

      <div className="admin-overview-grid">
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">ASSESSMENT BATTERY</span><h2>Records by exercise</h2></div><Link to="/admin/assessments">Browse records <ArrowRight size={14} /></Link></div>
          <div className="admin-breakdown-list">{overview.assessment_breakdown.map((item) => <div className="admin-breakdown-row" key={item.exercise_type}><span>{exerciseName(item.exercise_type)}</span><strong>{item.count}</strong></div>)}</div>
        </Card>
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">SERVICE STATUS</span><h2>Current configuration</h2></div></div>
          <div className="admin-service-list"><div><span>API</span><Badge tone="success">{overview.system_status.api}</Badge></div><div><span>Database connection</span><Badge tone="success">{overview.system_status.database}</Badge></div><div><span>Pose model file</span><Badge tone={overview.system_status.pose_model === 'available' ? 'success' : 'warning'}>{overview.system_status.pose_model}</Badge></div></div>
          <p className="admin-muted-note">Pose model status indicates file presence only; it does not verify inference readiness.</p>
        </Card>
      </div>

      <section className="admin-overview-grid">
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">RECENT ACTIVITY</span><h2>Latest assessments</h2></div><Link to="/admin/assessments">All assessments <ArrowRight size={14} /></Link></div>
          {overview.recent_assessments.length ? <div className="admin-compact-list">{overview.recent_assessments.map((item) => <Link to={`/admin/assessments/${item.assessment_id}`} key={item.assessment_id} className="admin-compact-row"><div><strong>{exerciseName(item.exercise_type)}</strong><span>{item.athlete_name ?? item.athlete_email ?? 'Legacy or unlinked record'} · {dateTime(item.submitted_at)}</span></div><span>{displayValue(item.accepted_count)} accepted</span></Link>)}</div> : <p className="admin-empty-copy">No assessment records are currently returned.</p>}
        </Card>
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">NEW ACCOUNTS</span><h2>Recently registered athletes</h2></div><Link to="/admin/athletes">Athlete directory <ArrowRight size={14} /></Link></div>
          {overview.recently_registered_athletes.length ? <div className="admin-compact-list">{overview.recently_registered_athletes.map((athlete) => <Link to={`/admin/athletes/${athlete.athlete_id}`} key={athlete.athlete_id} className="admin-compact-row"><div><strong>{athlete.full_name ?? 'Profile not completed'}</strong><span>{athlete.email} · {dateTime(athlete.registered_at)}</span></div><Badge tone={athlete.profile_completion_status === 'complete' ? 'success' : 'neutral'}>{athlete.profile_completion_status}</Badge></Link>)}</div> : <p className="admin-empty-copy">No athlete accounts are currently returned.</p>}
        </Card>
      </section>
    </>}
  </div>
}
