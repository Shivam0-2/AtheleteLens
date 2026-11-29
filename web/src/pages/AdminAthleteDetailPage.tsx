import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, FileClock, Users } from 'lucide-react'
import { getAdminAssessments, getAdminAthlete } from '../api/client'
import type { AdminAssessmentItem, AdminAthleteDetail, AdminPage } from '../types'
import { PageHeading } from '../components/layout/PageContainer'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { LoadingState } from '../components/ui/States'
import { dateTime, displayValue, exerciseName } from './adminUtils'

const profileLabels: Record<string, string> = {
  full_name: 'Full name', date_of_birth: 'Date of birth', gender: 'Gender', height_cm: 'Height (cm)',
  weight_kg: 'Weight (kg)', dominant_hand: 'Dominant hand', fitness_experience_level: 'Fitness experience',
  primary_sport: 'Primary sport', secondary_sport: 'Secondary sport', playing_position: 'Playing position',
  years_of_experience: 'Years of experience', training_frequency: 'Training frequency',
  fitness_goals: 'Fitness goals', profile_photo_url: 'Profile photo URL',
}

export function AdminAthleteDetailPage() {
  const { athleteId = '' } = useParams()
  const [detail, setDetail] = useState<AdminAthleteDetail | null>(null)
  const [assessments, setAssessments] = useState<AdminPage<AdminAssessmentItem> | null>(null)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([getAdminAthlete(athleteId), getAdminAssessments({ athleteId, page, pageSize: 20, sort: 'newest' })])
      .then(([athleteResult, assessmentResult]) => {
        if (!active) return
        setDetail(athleteResult)
        setAssessments(assessmentResult)
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Athlete details are unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [athleteId, page])

  return <div className="page-stack admin-workspace">
    <Link className="admin-back-link" to="/admin/athletes"><ArrowLeft size={15} /> Athlete directory</Link>
    {loading && <LoadingState label="Loading athlete profile and history…" />}
    {error && <div className="form-error" role="alert">{error}</div>}
    {detail && <>
      <PageHeading eyebrow="ATHLETE RECORD" title={detail.athlete.full_name ?? 'Profile not completed'} description={detail.athlete.email} actions={<Badge tone={detail.athlete.is_active ? 'success' : 'neutral'}>{detail.athlete.is_active ? 'Active account' : 'Inactive account'}</Badge>} />
      <div className="admin-overview-grid">
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">PROFILE</span><h2>Athlete information</h2></div><Users size={18} /></div>
          <div className="admin-detail-grid">{Object.entries(profileLabels).map(([key, label]) => <div key={key}><span>{label}</span><strong>{displayValue(detail.profile?.[key])}</strong></div>)}</div>
          <div className="admin-detail-status"><Badge tone={detail.athlete.profile_completion_status === 'complete' ? 'success' : 'warning'}>{detail.athlete.profile_completion_status} · {detail.athlete.profile_completion_percentage}%</Badge><span>Registered {dateTime(detail.athlete.registered_at)}</span></div>
        </Card>
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">ASSESSMENT SUMMARY</span><h2>Exercise record counts</h2></div><FileClock size={18} /></div>
          {assessments?.items.length ? <div className="admin-breakdown-list">{Object.entries(assessments.items.reduce<Record<string, number>>((counts, item) => { counts[item.exercise_type] = (counts[item.exercise_type] ?? 0) + 1; return counts }, {})).map(([type, count]) => <div className="admin-breakdown-row" key={type}><span>{exerciseName(type)}</span><strong>{count}</strong></div>)}</div> : <p className="admin-empty-copy">No assessment records are currently linked to this account.</p>}
          {assessments && assessments.total > 0 && <p className="admin-muted-note">Exercise counts above are for the current history page.</p>}
        </Card>
      </div>
      <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">ATHLETE HISTORY</span><h2>Assessments</h2></div><span>{detail.athlete.assessment_count} total linked records</span></div>
        {assessments?.items.length ? <div className="admin-compact-list">{assessments.items.map((item) => <Link to={`/admin/assessments/${item.assessment_id}`} key={item.assessment_id} className="admin-compact-row"><div><strong>{exerciseName(item.exercise_type)}</strong><span>{dateTime(item.submitted_at)} · {displayValue(item.pose_detection_percentage)}% pose detection</span></div><span>{displayValue(item.accepted_count)} accepted / {displayValue(item.rejected_count)} rejected</span></Link>)}</div> : <p className="admin-empty-copy">No linked assessment history to display.</p>}
        {assessments && assessments.total > assessments.page_size && <div className="admin-pagination"><button className="ui-button ui-button--secondary ui-button--sm" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button><span>Page {page} of {Math.ceil(assessments.total / assessments.page_size)}</span><button className="ui-button ui-button--secondary ui-button--sm" disabled={page >= Math.ceil(assessments.total / assessments.page_size)} onClick={() => setPage((value) => Math.min(Math.ceil(assessments.total / assessments.page_size), value + 1))}>Next</button></div>}
      </Card>
    </>}
  </div>
}
