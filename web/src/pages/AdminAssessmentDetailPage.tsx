import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Braces, Ruler, Video } from 'lucide-react'
import { getAdminAssessment } from '../api/client'
import { resolveApiUrl } from '../api/config'
import { AttemptList } from '../components/AttemptList'
import { QualitySummary } from '../components/QualitySummary'
import { Warnings } from '../components/Warnings'
import { PageHeading } from '../components/layout/PageContainer'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { LoadingState } from '../components/ui/States'
import type { AdminAssessmentDetail } from '../types'
import { dateTime, displayValue, exerciseName } from './adminUtils'

function accepted(detail: AdminAssessmentDetail) {
  const response = detail.response
  return response.exercise_type === 'push_up' ? response.accepted_repetition_timestamps : response.accepted_attempts
}

function rejected(detail: AdminAssessmentDetail) {
  const response = detail.response
  return response.exercise_type === 'push_up' ? response.rejected_events : response.rejected_attempts
}

function acceptedCount(detail: AdminAssessmentDetail) {
  return detail.response.exercise_type === 'push_up' ? detail.response.detected_repetitions : detail.response.accepted_attempt_count
}

function measurementFields(detail: AdminAssessmentDetail): Array<[string, unknown]> {
  const response = detail.response
  if (response.exercise_type === 'push_up') return [
    ['Valid elbow-angle frames', response.frames_with_valid_elbow_angle],
    ['Average elbow angle (degrees)', response.average_elbow_angle_degrees],
    ['Minimum elbow angle (degrees)', response.minimum_elbow_angle_degrees],
    ['Maximum elbow angle (degrees)', response.maximum_elbow_angle_degrees],
  ]
  return Object.entries(response.measurement_summary)
    .filter(([, value]) => value === null || ['string', 'number', 'boolean'].includes(typeof value))
}

export function AdminAssessmentDetailPage() {
  const { assessmentId = '' } = useParams()
  const [detail, setDetail] = useState<AdminAssessmentDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true)
    getAdminAssessment(assessmentId).then((result) => { if (active) setDetail(result) })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : 'Assessment details are unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [assessmentId])

  const response = detail?.response
  const videoUrl = response?.annotated_video_available && response.annotated_video_url ? resolveApiUrl(response.annotated_video_url) : null
  const calibration = response?.exercise_type === 'standing_broad_jump' ? response.measurement_summary.calibration : undefined
  return <div className="page-stack admin-workspace">
    <Link className="admin-back-link" to="/admin/assessments"><ArrowLeft size={15} /> Assessment records</Link>
    {loading && <LoadingState label="Loading complete assessment response…" />}
    {error && <div className="form-error" role="alert">{error}</div>}
    {detail && response && <>
      <PageHeading eyebrow="ASSESSMENT RECORD" title={exerciseName(detail.exercise_type)} description={`${detail.athlete_name ?? detail.athlete_email ?? 'Legacy or unlinked athlete'} · ${dateTime(detail.submitted_at)}`} actions={<Badge tone="success">{response.processing_status}</Badge>} />
      <section className="admin-metric-grid admin-assessment-facts"><Card className="admin-metric"><span>Video</span><strong className="admin-fact-value">{response.input_filename}</strong><small>{response.video.width} × {response.video.height} px · {displayValue(response.video.fps)} FPS</small></Card><Card className="admin-metric"><span>Pose detection</span><strong>{displayValue(response.pose_detection_percentage)}%</strong><small>{response.frames_with_detected_poses} / {response.total_frames_processed} frames</small></Card><Card className="admin-metric"><span>Accepted / rejected</span><strong>{displayValue(acceptedCount(detail))} / {rejected(detail).length}</strong><small>Detector-reported events</small></Card><Card className="admin-metric"><span>Record ID</span><strong className="admin-id-value">{detail.assessment_id}</strong><small>Stored response record</small></Card></section>

      <div className="admin-overview-grid">
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">EVENT REVIEW</span><h2>Accepted and rejected attempts</h2></div></div><AttemptList accepted={accepted(detail)} rejected={rejected(detail)} exerciseType={detail.exercise_type} /></Card>
        <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">MEASUREMENT QUALITY</span><h2>Tracking indicators</h2></div></div><QualitySummary response={response} /></Card>
      </div>

      <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">RETURNED VALUES</span><h2>Measurement summary</h2></div></div>
        {measurementFields(detail).length ? <div className="admin-detail-grid">{measurementFields(detail).map(([key, value]) => <div key={key}><span>{key.replaceAll('_', ' ')}</span><strong>{displayValue(value)}</strong></div>)}</div> : <p className="admin-empty-copy">No scalar measurement summary fields were returned. Full response remains available below.</p>}
        {detail.exercise_type === 'standing_broad_jump' && <p className="admin-muted-note">Pixel displacement is not a physical distance. Meter and centimeter values are only available when the assessment reports valid ground-reference calibration.</p>}
      </Card>

      {calibration && typeof calibration === 'object' && <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">GROUND REFERENCE</span><h2><Ruler size={16} /> Broad-jump calibration</h2></div></div><pre className="admin-json-block">{JSON.stringify(calibration, null, 2)}</pre></Card>}
      <Warnings items={response.warnings ?? []} />
      <Card className="admin-overview-panel"><div className="admin-panel-heading"><div><span className="page-eyebrow">ANNOTATED VIDEO</span><h2><Video size={16} /> Playback</h2></div><Badge tone={videoUrl ? 'success' : 'neutral'}>{videoUrl ? 'Available' : 'Unavailable'}</Badge></div>
        {videoUrl ? <video className="admin-annotated-video" controls playsInline preload="metadata"><source src={videoUrl} type="video/mp4" />This browser could not play the annotated MP4.</video> : <p className="admin-empty-copy">No generated annotated video is available for this record.</p>}
      </Card>
      <Card className="admin-overview-panel"><details className="admin-json-details"><summary><Braces size={15} /> Raw assessment response</summary><pre className="admin-json-block">{JSON.stringify(response, null, 2)}</pre></details></Card>
      <Card className="admin-overview-panel"><details className="admin-json-details"><summary><Braces size={15} /> Stored configuration and algorithm metadata</summary><pre className="admin-json-block">{JSON.stringify({ configuration: detail.configuration, algorithm_version: detail.algorithm_version }, null, 2)}</pre></details></Card>
    </>}
  </div>
}
