import { useEffect, useState } from 'react'
import { ArrowRight, Beaker, CircleHelp, Clock3, Dumbbell, FileClock, MoveUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ExerciseCard } from '../components/ExerciseCard'
import { exercises } from '../data/exercises'
import { useAuth } from '../auth/AuthContext'
import { getAthleteAssessmentHistory, getAthleteProfileCompletion } from '../api/client'
import type { AssessmentRecord } from '../types'
import type { AthleteProfileCompletion } from '../types'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/States'
import { PageHeading } from '../components/layout/PageContainer'

function exerciseLabel(record: AssessmentRecord): string {
  const type = record.exercise_type
  const routeKey = Object.entries({
    pushups: 'push_up', curlups: 'curl_up', 'vertical-jumps': 'vertical_jump', 'broad-jumps': 'standing_broad_jump',
  }).find(([, exerciseType]) => exerciseType === type)?.[0]
  return exercises.find((exercise) => exercise.key === routeKey)?.name ?? type.replaceAll('_', ' ')
}

function acceptedLabel(record: AssessmentRecord): string {
  const response = record.response
  const count = response.exercise_type === 'push_up' ? response.detected_repetitions : response.accepted_attempt_count
  return `${count} ${response.exercise_type === 'push_up' || response.exercise_type === 'curl_up' ? 'repetitions' : 'attempts'} reported`
}

export function DashboardPage() {
  const { user } = useAuth()
  const [history, setHistory] = useState<AssessmentRecord[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [profileCompletion, setProfileCompletion] = useState<AthleteProfileCompletion | null>(null)
  useEffect(() => {
    getAthleteAssessmentHistory().then(setHistory).catch((error: unknown) => {
      setHistoryError(error instanceof Error ? error.message : 'Assessment history is unavailable.')
    })
    getAthleteProfileCompletion().then(setProfileCompletion).catch(() => {})
  }, [])
  return <div className="page-stack foundation-dashboard">
    <PageHeading eyebrow="ATHLETE WORKSPACE" title={`Welcome${user?.email ? `, ${user.email.split('@')[0]}` : ''}`} description="A considered view of your movement assessments and recorded results." actions={<Badge tone="warning">Preliminary research prototype</Badge>} />
    {profileCompletion && <Card className="dashboard-profile-card"><div><span className="page-eyebrow">YOUR PROFILE</span><strong>{profileCompletion.completion_percentage}% complete</strong><span>{profileCompletion.missing_recommended_fields.length ? 'Recommended details can still be added.' : 'Recommended profile details are filled in.'}</span></div><Link to="/profile" className="ui-text-link">Review profile <ArrowRight size={15} /></Link></Card>}
    <section className="dashboard-lead"><div className="dashboard-lead-copy"><span className="page-eyebrow">MOVEMENT, WITH CONTEXT</span><h2>Review the work.<br /><em>Understand the signal.</em></h2><p>Choose a protocol, submit a video, and review only the measurements returned by the assessment service.</p><Link to="/exercises" className="ui-button ui-button--primary ui-button--md">Explore assessments <ArrowRight size={16} /></Link></div><div className="dashboard-lead-note"><span>ASSESSMENT BATTERY</span><strong>Four movement protocols</strong><p>Push-ups · Curl-ups · Vertical jump · Broad jump</p><MoveUpRight size={22} aria-hidden="true" /></div></section>
    <div className="foundation-section-heading"><div><span className="page-eyebrow">ASSESSMENT BATTERY</span><h2>Choose a protocol</h2></div><Link to="/exercises" className="ui-text-link">View all <ArrowRight size={15} /></Link></div>
    <div className="exercise-grid">{exercises.map((exercise, index) => <ExerciseCard key={exercise.key} exercise={exercise} index={index} />)}</div>
    <section className="foundation-section-heading history-section-heading"><div><span className="page-eyebrow">SAVED ASSESSMENTS</span><h2>Recent history</h2><p>Records returned for your authenticated account.</p></div><FileClock size={19} aria-hidden="true" /></section>
    <Card className="foundation-history-card">{history.length ? <div className="history-list">{history.map((item) => <Link key={item.assessment_id} to={`/results/${item.assessment_id}`} className="history-row"><div className="history-exercise-mark">{exerciseLabel(item).slice(0, 1).toUpperCase()}</div><div className="history-main"><strong>{exerciseLabel(item)}</strong><span>{item.response.input_filename} · {new Date(item.submitted_at).toLocaleString()}</span></div><div className="history-result">{acceptedLabel(item)}</div><ArrowRight size={15} /></Link>)}</div> : <EmptyState title={historyError ? 'History is unavailable' : 'No saved assessments yet'} description={historyError ?? 'Completed assessments associated with your account will appear here.'} />}</Card>
    <div className="foundation-notes"><Card><div className="foundation-note-icon"><Beaker size={17} /></div><div><strong>Research prototype</strong><p>Measurements are preliminary, not scientifically validated, and not a substitute for professional evaluation.</p></div></Card><Card><div className="foundation-note-icon"><CircleHelp size={17} /></div><div><strong>How to get a useful recording</strong><p>Use a clear, well-lit video with the athlete fully visible. Results report only data returned by the assessment service.</p></div></Card></div>
    <div className="dashboard-caption"><span><Clock3 size={14} /> {history.length} persisted response{history.length === 1 ? '' : 's'} returned for your account.</span><span><Dumbbell size={14} /> AthleteLens performance lab</span></div>
  </div>
}
