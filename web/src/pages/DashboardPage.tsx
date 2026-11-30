import { useEffect, useState } from 'react'
import { ArrowRight, Beaker, CircleHelp, Clock3, Dumbbell, MoveUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ExerciseCard } from '../components/ExerciseCard'
import { AssessmentHistory } from '../components/AssessmentHistory'
import { exercises } from '../data/exercises'
import { useAuth } from '../auth/AuthContext'
import { getAthleteAssessmentHistory, getAthleteProfile, getAthleteProfileCompletion } from '../api/client'
import type { AssessmentRecord } from '../types'
import type { AthleteProfile, AthleteProfileCompletion } from '../types'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { PageHeading } from '../components/layout/PageContainer'

export function dashboardGreeting(fullName: string | null | undefined, email: string | null | undefined): string {
  const name = fullName?.trim()
  const normalizedName = name?.toLowerCase()
  const emailValue = email?.trim().toLowerCase()
  const emailPrefix = emailValue?.split('@')[0]
  if (!name || name.includes('@') || normalizedName === emailValue || normalizedName === emailPrefix) return 'Welcome back'
  return `Welcome, ${name}`
}

export function DashboardPage() {
  const { user } = useAuth()
  const [history, setHistory] = useState<AssessmentRecord[]>([])
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [historyState, setHistoryState] = useState<'loading' | 'loaded' | 'error'>('loading')
  const [historyRequestVersion, setHistoryRequestVersion] = useState(0)
  const [profile, setProfile] = useState<AthleteProfile | null>(null)
  const [profileCompletion, setProfileCompletion] = useState<AthleteProfileCompletion | null>(null)
  useEffect(() => {
    let active = true
    setHistoryState('loading')
    setHistoryError(null)
    getAthleteAssessmentHistory().then((records) => {
      if (!active) return
      setHistory(records)
      setHistoryState('loaded')
    }).catch((error: unknown) => {
      if (!active) return
      setHistoryError(error instanceof Error ? error.message : 'Assessment history is unavailable.')
      setHistoryState('error')
    })
    return () => { active = false }
  }, [historyRequestVersion])
  useEffect(() => {
    let active = true
    getAthleteProfile().then((savedProfile) => {
      if (active) setProfile(savedProfile)
    }).catch(() => {})
    getAthleteProfileCompletion().then((completion) => {
      if (active) setProfileCompletion(completion)
    }).catch(() => {})
    return () => { active = false }
  }, [])

  function retryHistory() {
    setHistoryState('loading')
    setHistoryRequestVersion((version) => version + 1)
  }
  return <div className="page-stack foundation-dashboard">
    <PageHeading eyebrow="ATHLETE WORKSPACE" title={dashboardGreeting(profile?.full_name, user?.email)} description="A considered view of your movement assessments and recorded results." actions={<Badge tone="warning">Preliminary research prototype</Badge>} />
    {profileCompletion && <Card className="dashboard-profile-card"><div><span className="page-eyebrow">YOUR PROFILE</span><strong>{profileCompletion.completion_percentage}% complete</strong><span>{profileCompletion.missing_recommended_fields.length ? 'Recommended details can still be added.' : 'Recommended profile details are filled in.'}</span></div><Link to="/profile" className="ui-text-link">Review profile <ArrowRight size={15} /></Link></Card>}
    <section className="dashboard-lead"><div className="dashboard-lead-copy"><span className="page-eyebrow">MOVEMENT, WITH CONTEXT</span><h2>Review the work.<br /><em>Understand the signal.</em></h2><p>Choose a protocol, submit a video, and review only the measurements returned by the assessment service.</p><Link to="/exercises" className="ui-button ui-button--primary ui-button--md">Explore assessments <ArrowRight size={16} /></Link></div><div className="dashboard-lead-note"><span>ASSESSMENT BATTERY</span><strong>Four movement protocols</strong><p>Push-ups · Curl-ups · Vertical jump · Broad jump</p><MoveUpRight size={22} aria-hidden="true" /></div></section>
    <div className="foundation-section-heading"><div><span className="page-eyebrow">ASSESSMENT BATTERY</span><h2>Choose a protocol</h2></div><Link to="/exercises" className="ui-text-link">View all <ArrowRight size={15} /></Link></div>
    <div className="exercise-grid">{exercises.map((exercise, index) => <ExerciseCard key={exercise.key} exercise={exercise} index={index} />)}</div>
    <AssessmentHistory state={historyState} records={history} error={historyError} onRetry={retryHistory} />
    <div className="foundation-notes"><Card><div className="foundation-note-icon"><Beaker size={17} /></div><div><strong>Research prototype</strong><p>Measurements are preliminary, not scientifically validated, and not a substitute for professional evaluation.</p></div></Card><Card><div className="foundation-note-icon"><CircleHelp size={17} /></div><div><strong>How to get a useful recording</strong><p>Use a clear, well-lit video with the athlete fully visible. Results report only data returned by the assessment service.</p></div></Card></div>
    <div className="dashboard-caption"><span><Clock3 size={14} /> {historyState === 'loaded' ? `${history.length} persisted response${history.length === 1 ? '' : 's'} returned for your account.` : historyState === 'loading' ? 'Loading persisted assessment history.' : 'Assessment history is unavailable.'}</span><span><Dumbbell size={14} /> AthleteLens performance lab</span></div>
  </div>
}
