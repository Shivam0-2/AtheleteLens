import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { ArrowLeft, ArrowRight, Camera, CircleAlert, LoaderCircle, Ruler, Video } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { submitAssessment, AssessmentApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { VideoPicker } from '../components/VideoPicker'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { PageHeading } from '../components/layout/PageContainer'
import { CURL_UP_SUBMISSION_CONFIG } from '../data/assessmentConfig'
import { getExercise } from '../data/exercises'
import { isSupportedVideoFile } from '../data/videoFiles'
import { saveAssessment } from '../data/assessmentStore'

type UploadState = 'idle' | 'selected' | 'uploading' | 'success' | 'failed'
interface ImagePoint { x: number; y: number }

export function AssessmentPage() {
  const { exercise: exerciseKey } = useParams()
  const exercise = getExercise(exerciseKey)
  const navigate = useNavigate()
  const { user } = useAuth()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 })
  const [points, setPoints] = useState<ImagePoint[]>([])
  const [knownLength, setKnownLength] = useState('')
  const [uploadState, setUploadState] = useState<UploadState>('idle')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null)
      setNaturalSize({ width: 0, height: 0 })
      setPoints([])
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  if (!exercise) return <section className="empty-state"><CircleAlert size={25} /><h2>Assessment not found</h2><p>Choose one of the available movement protocols.</p><Link to="/exercises" className="ui-button ui-button--secondary ui-button--md">Back to assessments</Link></section>
  const selectedExercise = exercise
  const broad = selectedExercise.key === 'broad-jumps'
  const curlup = selectedExercise.key === 'curlups'
  const isUploading = uploadState === 'uploading'

  function selectFile(next: File | null) {
    setErrorMessage(null)
    setPoints([])
    setNaturalSize({ width: 0, height: 0 })
    if (next && !isSupportedVideoFile(next)) {
      setFile(null)
      setUploadState('failed')
      setErrorMessage('Choose an MP4, MOV, AVI, MKV, M4V, or WebM video file.')
      return
    }
    setFile(next)
    setUploadState(next ? 'selected' : 'idle')
  }

  function selectCalibrationPoint(event: MouseEvent<HTMLVideoElement>) {
    if (!naturalSize.width || !naturalSize.height || points.length >= 2) return
    const video = event.currentTarget
    const rect = event.currentTarget.getBoundingClientRect()
    const relativeX = event.clientX - rect.left
    const relativeY = event.clientY - rect.top
    // Ignore the native control strip: its clicks are not points on the video image.
    if (relativeY > rect.height - Math.min(46, rect.height * 0.13)) return
    const scale = Math.min(rect.width / naturalSize.width, rect.height / naturalSize.height)
    const displayedWidth = naturalSize.width * scale
    const displayedHeight = naturalSize.height * scale
    const offsetX = (rect.width - displayedWidth) / 2
    const offsetY = (rect.height - displayedHeight) / 2
    const imageX = (relativeX - offsetX) / scale
    const imageY = (relativeY - offsetY) / scale
    if (imageX < 0 || imageX >= naturalSize.width || imageY < 0 || imageY >= naturalSize.height) return
    video.pause()
    const x = Math.round(imageX)
    const y = Math.round(imageY)
    setPoints((current) => current.length >= 2 ? [{ x, y }] : [...current, { x, y }])
    setErrorMessage(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (uploadState === 'uploading') return
    if (!file) {
      setUploadState('failed')
      setErrorMessage('Select a video before submitting the assessment.')
      return
    }

    let config: Record<string, unknown> | undefined
    if (selectedExercise.key === 'curlups') {
      config = { ...CURL_UP_SUBMISSION_CONFIG }
    }

    if (selectedExercise.key === 'broad-jumps' && (points.length > 0 || knownLength.trim())) {
      const length = Number(knownLength)
      if (points.length !== 2) {
        setUploadState('failed')
        setErrorMessage('Select both endpoints of the ground reference, or clear the calibration inputs to submit in pixels only.')
        return
      }
      if (!Number.isFinite(length) || length <= 0) {
        setUploadState('failed')
        setErrorMessage('Enter a positive, finite reference length in meters.')
        return
      }
      const dx = points[1].x - points[0].x
      const dy = points[1].y - points[0].y
      const referencePixels = Math.hypot(dx, dy)
      if (referencePixels < 2) {
        setUploadState('failed')
        setErrorMessage('The reference points are too close together. Select two clearly separated points.')
        return
      }
      if (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI > 15) {
        setUploadState('failed')
        setErrorMessage('The reference should align with the horizontal jump direction in the video (within 15°).')
        return
      }
      const approximateScale = referencePixels / length
      if (approximateScale < 10 || approximateScale > 100_000) {
        setUploadState('failed')
        setErrorMessage('This reference length and point spacing produce a scale outside the API calibration limits.')
        return
      }
      config = {
        reference_endpoint_a_x_px: points[0].x,
        reference_endpoint_a_y_px: points[0].y,
        reference_endpoint_b_x_px: points[1].x,
        reference_endpoint_b_y_px: points[1].y,
        reference_length_m: length,
      }
    }

    setUploadState('uploading')
    setErrorMessage(null)
    try {
      if (!user) throw new AssessmentApiError('Your session has expired. Sign in again before submitting this assessment.', 401)
      const submission = await submitAssessment(selectedExercise.key, file, config)
      const response = submission.response
      const saved = saveAssessment(response, user.id)
      setUploadState('success')
      const recordId = submission.assessmentId ?? saved?.id
      navigate(recordId ? `/results/${recordId}` : '/results', {
        state: { response, exerciseKey: selectedExercise.key, recordId, persistenceUnavailable: !submission.assessmentId },
      })
    } catch (error) {
      setUploadState('failed')
      setErrorMessage(error instanceof AssessmentApiError ? error.message : 'The assessment could not be completed. Please try again.')
    }
  }

  return <div className="page-stack foundation-assessment-setup">
    <Link to="/exercises" className="setup-back-link"><ArrowLeft size={15} /> Assessment library</Link>
    <PageHeading
      eyebrow={selectedExercise.focus}
      title={selectedExercise.name}
      description={selectedExercise.description}
      actions={<Badge tone="warning">Preliminary protocol</Badge>}
    />

    <form className="assessment-layout setup-layout" onSubmit={handleSubmit}>
      <Card className="setup-main-card">
        <div className="setup-section-heading">
          <div><span className="page-eyebrow">VIDEO SUBMISSION</span><h2>Prepare your assessment</h2></div>
          <Video size={19} aria-hidden="true" />
        </div>
        <VideoPicker file={file} onFileSelected={selectFile} disabled={isUploading} />

        <section className="setup-guidance" aria-labelledby="recording-guidance-title">
          <div className="setup-guidance-icon"><Camera size={17} aria-hidden="true" /></div>
          <div><h3 id="recording-guidance-title">Recording checklist</h3><p>Keep the athlete and relevant joints visible. Use a stable camera and good lighting, and record the complete movement.</p></div>
        </section>

        {curlup && <section className="setup-config-section" aria-labelledby="curlup-config-title">
          <div className="setup-config-heading"><div><span className="page-eyebrow">CURL-UP PROTOCOL</span><h3 id="curlup-config-title">Assessment settings</h3></div><Badge tone="warning">Experimental</Badge></div>
          <p>The existing AthleteLens experimental protocol settings are applied automatically for this assessment.</p>
        </section>}

        {broad && <section className="setup-config-section" aria-labelledby="broad-calibration-title">
          <div className="setup-config-heading"><div><span className="page-eyebrow">BROAD-JUMP CONFIGURATION</span><h3 id="broad-calibration-title">Ground-reference calibration</h3></div><Badge>Optional</Badge></div>
          <p>Place a known-length reference flat on the ground, parallel to the jump direction and near the landing path. Select its two endpoints in the video preview.</p>
          {previewUrl ? <div className="calibration-video-panel setup-calibration-panel">
            <div className="calibration-frame" style={naturalSize.width && naturalSize.height ? { maxWidth: `${Math.min(920, 420 * naturalSize.width / naturalSize.height)}px` } : undefined}>
              <video ref={videoRef} src={previewUrl} controls preload="metadata" onLoadedMetadata={(event) => setNaturalSize({ width: event.currentTarget.videoWidth, height: event.currentTarget.videoHeight })} onClick={selectCalibrationPoint} aria-label="Video preview for ground-reference calibration" />
              {naturalSize.width > 0 && <svg className="calibration-overlay" viewBox={`0 0 ${naturalSize.width} ${naturalSize.height}`} preserveAspectRatio="none" aria-hidden="true">
                {points.length === 2 && <line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y} />}
                {points.map((point, index) => <g key={`${point.x}-${point.y}`}><circle cx={point.x} cy={point.y} r={Math.max(5, naturalSize.width / 100)} /><text x={point.x + 10} y={point.y - 10}> {index === 0 ? 'A' : 'B'} </text></g>)}
              </svg>}
            </div>
            <div className="calibration-controls"><span>{naturalSize.width ? `Source frame ${naturalSize.width} × ${naturalSize.height}` : 'Loading video dimensions…'}</span><Button type="button" variant="ghost" size="sm" onClick={() => setPoints([])}>Clear points</Button></div>
            <p className="point-count">{points.length === 0 ? 'Select point A, then point B.' : points.length === 1 ? `A selected at (${points[0].x}, ${points[0].y}) px · select point B.` : `A (${points[0].x}, ${points[0].y}) px · B (${points[1].x}, ${points[1].y}) px`}</p>
          </div> : <div className="calibration-preview setup-calibration-empty">Choose a video to preview and mark the reference endpoints.</div>}
          <label className="setup-field setup-reference-length" htmlFor="reference-length"><Ruler size={15} aria-hidden="true" /> Known distance between points <span>(meters)</span>
            <Input id="reference-length" type="number" min="0.001" step="0.01" value={knownLength} onChange={(event) => setKnownLength(event.target.value)} placeholder="e.g. 2.00" disabled={isUploading} />
          </label>
          <p className="setup-calibration-note">Calibration applies to the reference ground plane and does not correct perspective distortion. If omitted, the API returns pixel displacement only.</p>
        </section>}

        {errorMessage && <div className="setup-error" role="alert"><CircleAlert size={17} aria-hidden="true" /><span>{errorMessage}</span></div>}
        {uploadState === 'failed' && <Button type="button" variant="ghost" size="sm" className="setup-dismiss-error" onClick={() => { setErrorMessage(null); setUploadState(file ? 'selected' : 'idle') }}>Dismiss error</Button>}
        <Button className="setup-submit-button" type="submit" disabled={isUploading || uploadState === 'success' || !file}>
          <span>{isUploading ? 'Uploading and processing…' : uploadState === 'success' ? 'Assessment complete' : file ? 'Submit assessment' : 'Choose a video to continue'}</span>
          {isUploading ? <LoaderCircle className="spin-icon" size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}
        </Button>
        {isUploading && <p className="setup-processing-note" role="status">The video is being analyzed by the pose pipeline. Keep this page open until processing finishes.</p>}
      </Card>

      <aside className="setup-context-column" aria-label="Protocol information">
        <Card className="setup-context-card">
          <div className="setup-context-icon" aria-hidden="true">{selectedExercise.icon}</div>
          <span className="page-eyebrow">PROTOCOL OVERVIEW</span>
          <h2>{selectedExercise.shortName}</h2>
          <p>{selectedExercise.description}</p>
          <dl className="setup-protocol-details">
            <div><dt>Measurement focus</dt><dd>{selectedExercise.focus}</dd></div>
            <div><dt>Configuration</dt><dd>{curlup ? 'Experimental settings applied automatically' : broad ? 'Ground calibration optional' : 'Server defaults'}</dd></div>
          </dl>
        </Card>
        <Card className="setup-prototype-note"><CircleAlert size={17} aria-hidden="true" /><p>Assessment output is experimental and has not been scientifically validated.</p></Card>
      </aside>
    </form>
  </div>
}
