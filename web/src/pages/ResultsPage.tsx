import { ArrowLeft, BookOpen, Braces, CheckCircle2, CircleAlert, Clock3, FileSearch, FileVideo2, Gauge, Info, Ruler, ScanLine, Sparkles, Target, TrendingUp } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { getAssessmentRecord } from '../api/client'
import { resolveApiUrl } from '../api/config'
import { AttemptList } from '../components/AttemptList'
import { QualitySummary } from '../components/QualitySummary'
import { Warnings } from '../components/Warnings'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { EmptyState, LoadingState } from '../components/ui/States'
import { PageHeading } from '../components/layout/PageContainer'
import { AssessmentCoachEntry } from '../features/coach/AssessmentCoachEntry'
import { getExercise } from '../data/exercises'
import { getAssessment, readAssessments } from '../data/assessmentStore'
import { generatePerformanceInsights } from '../insights/performanceInsights'
import type { AssessmentRecord, AssessmentResponse } from '../types'

interface ResultsLocationState { response?: AssessmentResponse; exerciseKey?: string; recordId?: string; persistenceUnavailable?: boolean }

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null
}

function athleteVisibleResponse(response: AssessmentResponse): AssessmentResponse {
  if (response.exercise_type !== 'curl_up' || !response.detector_configuration) return response
  const detectorConfiguration = Object.fromEntries(
    Object.entries(response.detector_configuration).filter(([key]) => !['extended_angle_deg', 'flexed_angle_deg'].includes(key)),
  )
  return { ...response, detector_configuration: detectorConfiguration }
}

function prettyLabel(key: string): string {
  return key.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function formatted(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Unavailable'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'string') return value.replaceAll('_', ' ')
  return 'See response details'
}

function Metric({ label, value, suffix, detail, primary = false }: { label: string; value: string | number; suffix?: string; detail?: string; primary?: boolean }) {
  return <div className={`result-measurement${primary ? ' result-measurement-primary' : ''}`}>
    <span className="result-measurement-label">{label}</span>
    <strong className="result-measurement-value">{value}<small>{suffix}</small></strong>
    {detail && <span className="result-measurement-detail">{detail}</span>}
  </div>
}

function Fact({ label, value, detail }: { label: string; value: string | number; detail?: string }) {
  return <div className="result-fact"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>
}

export function ResultsPage() {
  const location = useLocation()
  const { recordId: routeRecordId } = useParams()
  const { user } = useAuth()
  const state = location.state as ResultsLocationState | null
  const isServerRecordId = Boolean(routeRecordId && /^[a-f0-9]{32}$/.test(routeRecordId))
  const [serverRecord, setServerRecord] = useState<AssessmentRecord | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)
  const [serverLoading, setServerLoading] = useState(Boolean(routeRecordId && isServerRecordId && !state?.response))
  const [videoLoadError, setVideoLoadError] = useState(false)

  useEffect(() => {
    if (!routeRecordId || !isServerRecordId || !user) {
      setServerLoading(false)
      return
    }
    let active = true
    setServerLoading(true)
    setServerError(null)
    setServerRecord(null)
    getAssessmentRecord(routeRecordId).then((result) => {
      if (active) setServerRecord(result)
    }).catch((error: unknown) => {
      if (active) setServerError(error instanceof Error ? error.message : 'The persisted assessment could not be loaded.')
    }).finally(() => {
      if (active) setServerLoading(false)
    })
    return () => { active = false }
  }, [routeRecordId, isServerRecordId, user])

  const stored = routeRecordId && !isServerRecordId
    ? getAssessment(routeRecordId)
    : state?.recordId
      ? getAssessment(state.recordId)
      : state?.response
        ? null
        : readAssessments().find((item) => item.ownerId === user?.id) ?? null
  const response = state?.response ?? serverRecord?.response ?? stored?.response
  useEffect(() => setVideoLoadError(false), [response?.annotated_video_url])

  if (!response) return <div className="page-stack foundation-results">
    <PageHeading eyebrow="ASSESSMENT OUTPUT" title="Results" description="Review the measurements and events returned by the assessment service." />
    <Card className="results-empty-card">
      {serverLoading
        ? <LoadingState label="Loading the saved assessment…" />
        : <EmptyState
          title={serverError ? 'Assessment record unavailable' : 'No assessment response available'}
          description={serverError ?? (isServerRecordId ? 'The saved assessment could not be displayed.' : 'Submit a video to see the returned measurements and event details here.')}
          action={<Link to="/exercises" className="ui-button ui-button--primary ui-button--md">Choose an assessment</Link>}
        />}
    </Card>
  </div>

  const exerciseKeyForType: Record<string, string> = { push_up: 'pushups', curl_up: 'curlups', vertical_jump: 'vertical-jumps', standing_broad_jump: 'broad-jumps' }
  const exerciseKey = state?.exerciseKey ?? exerciseKeyForType[response.exercise_type] ?? 'pushups'
  const exercise = getExercise(exerciseKey)
  const accepted = response.exercise_type === 'push_up' ? response.accepted_repetition_timestamps : response.accepted_attempts
  const rejected = response.exercise_type === 'push_up' ? response.rejected_events : response.rejected_attempts
  const acceptedCount = response.exercise_type === 'push_up' ? response.detected_repetitions : response.accepted_attempt_count
  const isRepExercise = response.exercise_type === 'push_up' || response.exercise_type === 'curl_up'
  const isVertical = response.exercise_type === 'vertical_jump'
  const isBroad = response.exercise_type === 'standing_broad_jump'
  const measurementSummary = response.measurement_summary ?? {}
  const calibration = record(measurementSummary.calibration)
  const insights = generatePerformanceInsights(response)
  const responseId = serverRecord?.assessment_id ?? routeRecordId ?? state?.recordId ?? stored?.id ?? null
  const submittedAt = serverRecord?.submitted_at ?? stored?.savedAt ?? null
  const safeDetectorConfiguration = response.detector_configuration
    ? Object.fromEntries(Object.entries(response.detector_configuration).filter(([key]) => response.exercise_type !== 'curl_up' || !['extended_angle_deg', 'flexed_angle_deg'].includes(key)))
    : null
  const safeResponse = athleteVisibleResponse(response)
  const summaryFields = Object.entries(measurementSummary).filter(([key, value]) => {
    if (['calibration', 'measurements', 'accepted_attempts', 'rejected_attempts', 'accepted_repetitions', 'attempts_with_physical_distance'].includes(key)) return false
    if (key.endsWith('_percentage') || key === 'mean_visibility' || key === 'detected_repetitions') return false
    return typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' || value === null
  })

  let primaryLabel = isRepExercise ? 'Accepted repetitions' : 'Accepted attempts'
  let primaryValue: string | number = acceptedCount
  let primaryUnit = isRepExercise ? 'repetitions' : 'attempts'
  let primaryDetail = `${rejected.length} rejected event${rejected.length === 1 ? '' : 's'}`
  let secondaryMeasurements: Array<{ label: string; value: string | number; unit?: string; detail?: string }> = []

  if (response.exercise_type === 'push_up') {
    secondaryMeasurements = [
      { label: 'Average elbow angle', value: response.average_elbow_angle_degrees ?? 'Unavailable', unit: response.average_elbow_angle_degrees === null ? '' : '°', detail: `Range ${formatted(response.minimum_elbow_angle_degrees)}°–${formatted(response.maximum_elbow_angle_degrees)}°` },
    ]
  } else if (response.exercise_type === 'curl_up') {
    const averageAngle = measurementSummary.average_included_angle_deg
    secondaryMeasurements = [{ label: 'Average shoulder–hip–knee angle', value: typeof averageAngle === 'number' ? averageAngle.toFixed(1) : 'Unavailable', unit: typeof averageAngle === 'number' ? '°' : '', detail: 'Included angle measurement' }]
  } else if (isVertical) {
    const heights = response.accepted_attempts.map((attempt) => attempt.flight_time_height_cm).filter((height): height is number => typeof height === 'number' && Number.isFinite(height))
    const highestHeight = heights.length ? Math.max(...heights) : null
    primaryLabel = 'Flight-time height estimate'
    primaryValue = highestHeight === null ? 'Unavailable' : highestHeight.toFixed(2)
    primaryUnit = highestHeight === null ? '' : 'cm'
    primaryDetail = highestHeight === null ? 'No accepted attempt reported a height measurement' : `Highest reported estimate across ${heights.length} measured attempt${heights.length === 1 ? '' : 's'} · experimental`
    secondaryMeasurements = [{ label: 'Accepted jump attempts', value: acceptedCount, detail: `${rejected.length} rejected` }]
  } else if (isBroad) {
    const calibratedAttempts = response.accepted_attempts.filter((attempt) => attempt.physical_distance_available === true && typeof attempt.distance_cm === 'number' && Number.isFinite(attempt.distance_cm))
    const pixelAttempts = response.accepted_attempts.filter((attempt) => typeof attempt.horizontal_displacement_px === 'number' && Number.isFinite(attempt.horizontal_displacement_px))
    if (calibratedAttempts.length === 1) {
      const attempt = calibratedAttempts[0]
      const distanceCm = attempt.distance_cm
      primaryLabel = 'Calibrated horizontal distance'
      primaryValue = typeof distanceCm === 'number' ? distanceCm.toFixed(1) : 'Unavailable'
      primaryUnit = 'cm'
      primaryDetail = typeof attempt.distance_m === 'number' ? `${attempt.distance_m.toFixed(3)} m · physical calibration reported` : 'Physical calibration reported'
    } else if (calibratedAttempts.length > 1) {
      primaryLabel = 'Calibrated distances reported'
      primaryValue = calibratedAttempts.length
      primaryUnit = 'attempts'
      primaryDetail = 'Each returned distance is listed by attempt below.'
    } else {
      primaryLabel = 'Horizontal displacement'
      primaryValue = pixelAttempts.length ? `${Number(pixelAttempts[0].horizontal_displacement_px).toFixed(1)}` : 'Unavailable'
      primaryUnit = pixelAttempts.length ? 'px' : ''
      primaryDetail = pixelAttempts.length ? 'Image displacement only · physical distance unavailable without valid calibration' : 'No accepted attempt reported displacement'
    }
    secondaryMeasurements = [{ label: 'Accepted movement attempts', value: acceptedCount, detail: `${rejected.length} rejected` }]
  }

  const videoAvailable = response.annotated_video_available === true && Boolean(response.annotated_video_url)
  const videoUrl = videoAvailable ? resolveApiUrl(response.annotated_video_url!) : null
  const eventCountLabel = isRepExercise ? 'repetitions' : 'attempts'
  const displayName = exercise?.name ?? prettyLabel(response.exercise_type)

  return <div className="page-stack foundation-results" data-result-exercise={response.exercise_type}>
    <Link to="/exercises" className="results-back-link"><ArrowLeft size={15} /> Assessment library</Link>
    <header className="results-page-heading">
      <div><span className="page-eyebrow">ASSESSMENT RESULT</span><h1>{displayName}</h1><p>{response.input_filename}</p></div>
      <Badge tone={response.processing_status === 'completed' ? 'success' : 'warning'}><CheckCircle2 size={14} /> {prettyLabel(response.processing_status)}</Badge>
    </header>

    {state?.persistenceUnavailable && <div className="results-inline-note" role="status">This result is available for this page visit, but the assessment record was not saved by the backend.</div>}
    {serverError && state?.response && <div className="results-inline-note" role="status">The assessment response is displayed, but saved record metadata could not be loaded.</div>}
    <div className="results-research-notice"><ScanLine size={16} aria-hidden="true" /><span>{response.assessment_notice ?? 'Experimental computer-vision output; not scientifically validated.'}</span></div>

    <section className="results-overview-grid" aria-label="Primary assessment measurements">
      <Card className="results-primary-card">
        <div className="results-primary-top"><span className="page-eyebrow">PRIMARY MEASUREMENT</span><Badge>{prettyLabel(response.exercise_type)}</Badge></div>
        <Metric label={primaryLabel} value={primaryValue} suffix={primaryUnit} detail={primaryDetail} primary />
        <div className="results-secondary-grid">{secondaryMeasurements.map((item) => <Fact key={item.label} label={item.label} value={item.unit ? `${item.value} ${item.unit}` : item.value} detail={item.detail} />)}</div>
        {isBroad && response.accepted_attempts.length > 1 && <div className="broad-distance-list" aria-label="Reported broad-jump distances by attempt">
          {response.accepted_attempts.map((attempt, index) => <div key={`${String(attempt.attempt_number ?? index)}-${index}`}><span>Attempt {String(attempt.attempt_number ?? index + 1)}</span><strong>{attempt.physical_distance_available === true && typeof attempt.distance_cm === 'number' ? `${attempt.distance_cm.toFixed(1)} cm` : typeof attempt.horizontal_displacement_px === 'number' ? `${attempt.horizontal_displacement_px.toFixed(1)} px` : 'Unavailable'}</strong></div>)}
        </div>}
      </Card>
      <Card className="results-record-card">
        <div className="results-record-heading"><Clock3 size={16} aria-hidden="true" /><span>ASSESSMENT DETAILS</span></div>
        <dl className="results-record-facts">
          <div><dt>Exercise type</dt><dd>{prettyLabel(response.exercise_type)}</dd></div>
          <div><dt>Submitted</dt><dd>{submittedAt ? new Date(submittedAt).toLocaleString() : serverLoading ? 'Loading saved record…' : 'Unavailable'}</dd></div>
          <div><dt>Video</dt><dd>{response.video.width} × {response.video.height} px · {response.video.fps.toFixed(2)} FPS</dd></div>
          <div><dt>Frames processed</dt><dd>{response.total_frames_processed}</dd></div>
          <div><dt>Assessment ID</dt><dd>{responseId ?? 'Unavailable'}</dd></div>
        </dl>
        {isBroad && <div className="results-calibration-summary"><Ruler size={15} aria-hidden="true" /><div><strong>{response.physical_distance_available ? 'Physical distance available' : 'Physical distance unavailable'}</strong><span>{formatted(calibration?.explanation)}</span></div></div>}
        {Object.keys(safeDetectorConfiguration ?? {}).length > 0 && <details className="results-config-details"><summary>View protocol configuration</summary><dl className="results-config-list">{Object.entries(safeDetectorConfiguration!).map(([key, value]) => <div key={key}><dt>{prettyLabel(key)}</dt><dd>{formatted(value)}</dd></div>)}</dl>{response.exercise_type === 'curl_up' && <p>Experimental curl-up settings are applied by the assessment service.</p>}</details>}
      </Card>
    </section>

    <Card className="results-video-card" aria-labelledby="annotated-video-heading">
      <div className="results-section-heading"><div><span className="page-eyebrow">FRAME-BY-FRAME REVIEW</span><h2 id="annotated-video-heading">Annotated video</h2><p>Review the video overlay generated from the assessment response.</p></div><FileVideo2 size={18} aria-hidden="true" /></div>
      {videoAvailable && videoUrl
        ? videoLoadError
          ? <div className="results-video-unavailable" role="alert"><FileSearch size={19} /><div><strong>Video playback failed in this browser</strong><p>You can try opening the generated MP4 directly.</p><a href={videoUrl} target="_blank" rel="noreferrer">Open annotated video</a></div></div>
          : <video key={response.annotated_video_url} className="results-video-player" controls playsInline preload="metadata" aria-label={`${displayName} annotated video`} onError={() => setVideoLoadError(true)}><source src={videoUrl} type="video/mp4" />Your browser does not support MP4 playback.</video>
        : <div className="results-video-unavailable"><FileSearch size={19} /><div><strong>Annotated video unavailable</strong><p>No video is shown unless the assessment service generated and verified an output file.</p></div></div>}
    </Card>

    <section className="results-event-quality-grid">
      <Card className="results-events-card">
        <div className="results-section-heading"><div><span className="page-eyebrow">MOVEMENT BREAKDOWN</span><h2>Accepted and rejected {eventCountLabel}</h2><p>Events reported by the exercise detector.</p></div><Clock3 size={17} aria-hidden="true" /></div>
        <AttemptList accepted={accepted} rejected={rejected} exerciseType={response.exercise_type} />
      </Card>
      <Card className="results-quality-card">
        <div className="results-section-heading"><div><span className="page-eyebrow">TRACKING QUALITY</span><h2>Measurement availability</h2><p>Coverage describes usable measurements, not the probability that a result is correct.</p></div><Gauge size={17} aria-hidden="true" /></div>
        <QualitySummary response={response} />
        {response.measurement_quality && <details className="results-technical-details"><summary>Measurement quality details</summary><pre>{JSON.stringify(response.measurement_quality, null, 2)}</pre></details>}
        <Warnings items={response.warnings ?? []} />
      </Card>
    </section>

    {(summaryFields.length > 0 || isBroad && calibration || isVertical) && <Card className="results-measurement-details">
      <div className="results-section-heading"><div><span className="page-eyebrow">ADDITIONAL MEASUREMENTS</span><h2>Reported measurement details</h2></div><Info size={17} aria-hidden="true" /></div>
      {summaryFields.length > 0 && <dl className="results-summary-list">{summaryFields.map(([key, value]) => <div key={key}><dt>{prettyLabel(key)}</dt><dd>{formatted(value)}{key.endsWith('_deg') || key.endsWith('_angle_deg') ? '°' : key.endsWith('_cm') ? ' cm' : key.endsWith('_m') ? ' m' : ''}</dd></div>)}</dl>}
      {isBroad && calibration && <dl className="results-summary-list results-calibration-facts">
        <div><dt>Calibration status</dt><dd>{formatted(calibration.status)}</dd></div>
        <div><dt>Scale</dt><dd>{calibration.pixels_per_meter == null ? 'Unavailable' : `${formatted(calibration.pixels_per_meter)} px/m`}</dd></div>
        <div><dt>Reference length</dt><dd>{calibration.reference_length_m == null ? 'Unavailable' : `${formatted(calibration.reference_length_m)} m`}</dd></div>
        <div><dt>Calibration scope</dt><dd>{formatted(calibration.assumptions)}</dd></div>
      </dl>}
      {isVertical && <div className="results-method-note"><strong>Flight-time height estimate</strong><p>Height is calculated from flight time and assumes equal center-of-mass height at takeoff and confirmed landing. Foot/ankle contact times are video proxies, not force-plate measurements.</p></div>}
    </Card>}

    <section className="results-insights" aria-labelledby="performance-insights-heading">
      <div className="results-section-heading"><div><span className="page-eyebrow">EXPLAINABLE SUMMARY</span><h2 id="performance-insights-heading">Performance insights</h2><p>Observations are based on fields in this assessment response and are not validated grades.</p></div><Sparkles size={18} aria-hidden="true" /></div>
      <div className="results-insight-grid">
        <InsightGroup icon={<TrendingUp size={16} />} title="What went well" items={insights.strengths} empty="No positive movement observation can be made from the available fields." />
        <InsightGroup icon={<Info size={16} />} title="Areas to improve" items={insights.improvementAreas} empty="No specific improvement area was identified from this response." />
        <InsightGroup icon={<Target size={16} />} title="Recommended training focus" items={insights.trainingFocus} empty="No training focus is available." />
        <InsightGroup icon={<BookOpen size={16} />} title="Measurement explanations" items={insights.explanations} empty="No exercise-specific measurement was reported." />
        <InsightGroup icon={<CircleAlert size={16} />} title="Assessment limitations" items={insights.limitations} empty="No additional limitation text was returned." wide />
      </div>
      <p className="results-evidence-note">Tracking quality describes measurement availability and is separate from athletic performance.</p>
    </section>

    <AssessmentCoachEntry context={{ assessmentId: responseId, exerciseType: response.exercise_type, response }} />

    <details className="results-raw-response"><summary><Braces size={16} aria-hidden="true" /> View assessment response details</summary>
      {response.exercise_type === 'curl_up' && <p>Configured curl-up angle values are omitted from athlete-facing details.</p>}
      <pre>{JSON.stringify(safeResponse, null, 2)}</pre>
    </details>
    <Link to={`/assessments/${exerciseKey}`} className="results-run-another"><ArrowLeft size={15} /> Run another {exercise?.shortName.toLowerCase() ?? 'assessment'}</Link>
  </div>
}

function InsightGroup({ icon, title, items, empty, wide = false }: {
  icon: ReactNode
  title: string
  items: Array<{ title: string; detail: string; evidenceFields: string[] }>
  empty: string
  wide?: boolean
}) {
  return <section className={`results-insight-group${wide ? ' results-insight-group-wide' : ''}`}>
    <div className="results-insight-title">{icon}<h3>{title}</h3></div>
    {items.length === 0 ? <p className="results-insight-empty">{empty}</p> : <div className="results-insight-items">{items.map((entry, index) => <article className="results-insight-item" key={`${entry.title}-${index}`}>
      <strong>{entry.title}</strong><p>{entry.detail}</p><small>Response fields: {entry.evidenceFields.join(', ')}</small>
    </article>)}</div>}
  </section>
}
