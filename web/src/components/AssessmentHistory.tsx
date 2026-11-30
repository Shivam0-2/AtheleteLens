import { useState } from 'react'
import { ArrowUpRight, ChevronDown, Clock3, Ruler } from 'lucide-react'
import { Link } from 'react-router-dom'
import { exercises } from '../data/exercises'
import type { AssessmentRecord, AssessmentResponse } from '../types'
import { Badge } from './ui/Badge'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { EmptyState, LoadingState } from './ui/States'

const RECENT_LIMIT = 5

type HistoryState = 'loading' | 'loaded' | 'error'
type MeasurementSummary = {
  label: string
  value: string
  unit: string
  available: boolean
  availabilityLabel: string
  note?: string
}

function exerciseName(exerciseType: string): string {
  const exerciseKey: Record<string, string> = {
    push_up: 'pushups',
    curl_up: 'curlups',
    vertical_jump: 'vertical-jumps',
    standing_broad_jump: 'broad-jumps',
  }
  return exercises.find((exercise) => exercise.key === exerciseKey[exerciseType])?.name
    ?? exerciseType.replaceAll('_', ' ')
}

function numberValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function listOfRecords(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null && !Array.isArray(entry))
    : []
}

function formatValue(value: number, decimals = 0): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals }).format(value)
}

function getMeasurement(response: AssessmentResponse): MeasurementSummary {
  if (response.exercise_type === 'push_up') {
    const count = numberValue(response.detected_repetitions)
    const min = numberValue(response.minimum_elbow_angle_degrees)
    const max = numberValue(response.maximum_elbow_angle_degrees)
    return {
      label: 'Detected repetitions',
      value: count === null ? 'Unavailable' : formatValue(count),
      unit: count === null ? '' : count === 1 ? 'rep' : 'reps',
      available: count !== null,
      availabilityLabel: count === null ? 'Measurement unavailable' : 'Measurement available',
      note: min !== null && max !== null ? `Elbow-angle range ${formatValue(min, 1)}°–${formatValue(max, 1)}°` : undefined,
    }
  }

  if (response.exercise_type === 'curl_up') {
    const count = numberValue(response.accepted_attempt_count)
    const summary = response.measurement_summary as Record<string, unknown>
    const averageAngle = numberValue(summary.average_included_angle_deg)
    return {
      label: 'Detected repetitions',
      value: count === null ? 'Unavailable' : formatValue(count),
      unit: count === null ? '' : count === 1 ? 'rep' : 'reps',
      available: count !== null,
      availabilityLabel: count === null ? 'Measurement unavailable' : 'Measurement available',
      note: averageAngle === null ? undefined : `Average torso–thigh angle ${formatValue(averageAngle, 1)}°`,
    }
  }

  const attempts = listOfRecords(response.accepted_attempts)
  if (response.exercise_type === 'vertical_jump') {
    const heights = attempts.map((attempt) => numberValue(attempt.flight_time_height_cm)).filter((value): value is number => value !== null)
    const height = heights.length ? Math.max(...heights) : null
    return {
      label: 'Highest flight-time height estimate',
      value: height === null ? 'Unavailable' : formatValue(height, 2),
      unit: height === null ? '' : 'cm',
      available: height !== null,
      availabilityLabel: height === null ? 'Height unavailable' : 'Estimate available',
      note: height === null ? undefined : 'Experimental flight-time estimate',
    }
  }

  if (response.exercise_type === 'standing_broad_jump') {
    const calibrated = attempts.filter((attempt) => attempt.physical_distance_available === true)
      .map((attempt) => ({ cm: numberValue(attempt.distance_cm), m: numberValue(attempt.distance_m) }))
      .filter((distance) => distance.cm !== null || distance.m !== null)
    if (calibrated.length) {
      const distances = calibrated.map((distance) => distance.cm ?? (distance.m === null ? null : distance.m * 100))
        .filter((value): value is number => value !== null)
      const longest = Math.max(...distances)
      return {
        label: 'Longest calibrated distance',
        value: formatValue(longest, 1),
        unit: 'cm',
        available: true,
        availabilityLabel: 'Physical distance available',
        note: calibrated.length > 1 ? `Across ${calibrated.length} calibrated attempts` : undefined,
      }
    }

    const pixels = attempts.map((attempt) => numberValue(attempt.horizontal_displacement_px)).filter((value): value is number => value !== null)
    const displacement = pixels.length ? Math.max(...pixels) : null
    return {
      label: 'Horizontal image displacement',
      value: displacement === null ? 'Unavailable' : formatValue(displacement, 1),
      unit: displacement === null ? '' : 'px',
      available: false,
      availabilityLabel: 'Physical distance unavailable',
      note: displacement === null ? undefined : 'Pixel measurement only; no calibrated physical distance',
    }
  }

  return { label: 'Primary measurement', value: 'Unavailable', unit: '', available: false, availabilityLabel: 'Measurement unavailable' }
}

function submittedDate(record: AssessmentRecord): { label: string; dateTime?: string } {
  const date = new Date(record.submitted_at)
  return Number.isNaN(date.getTime())
    ? { label: 'Date unavailable' }
    : { label: date.toLocaleString(), dateTime: date.toISOString() }
}

function processingLabel(response: AssessmentResponse): string {
  const status = response.processing_status
  return typeof status === 'string' && status.trim()
    ? status.replaceAll('_', ' ').replace(/\b\w/g, (character) => character.toUpperCase())
    : 'Status unavailable'
}

function HistoryEntry({ record }: { record: AssessmentRecord }) {
  const name = exerciseName(record.exercise_type)
  const measurement = getMeasurement(record.response)
  const submitted = submittedDate(record)
  const processingStatus = record.response.processing_status
  const tone = processingStatus === 'completed' ? 'success' : processingStatus ? 'warning' : 'neutral'

  return <Link className="dashboard-history-entry" to={`/results/${record.assessment_id}`} aria-label={`Open saved ${name} assessment from ${submitted.label}`}>
    <span className="dashboard-history-symbol" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
    <span className="dashboard-history-main">
      <span className="dashboard-history-title"><strong>{name}</strong><Badge tone={tone}>{processingLabel(record.response)}</Badge></span>
      <span className="dashboard-history-date"><Clock3 size={14} aria-hidden="true" />{submitted.dateTime ? <time dateTime={submitted.dateTime}>{submitted.label}</time> : <span>{submitted.label}</span>}</span>
      <span className="dashboard-history-filename">{record.response.input_filename}</span>
    </span>
    <span className="dashboard-history-measurement">
      <span className="dashboard-history-measurement-label">{measurement.label}</span>
      <strong>{measurement.value}{measurement.unit && <small> {measurement.unit}</small>}</strong>
      {measurement.note && <span className="dashboard-history-measurement-note">{measurement.note}</span>}
      <span className={`dashboard-history-availability${measurement.available ? ' is-available' : ' is-unavailable'}`}><Ruler size={13} aria-hidden="true" />{measurement.availabilityLabel}</span>
    </span>
    <span className="dashboard-history-action">Open result <ArrowUpRight size={15} aria-hidden="true" /></span>
  </Link>
}

export function AssessmentHistory({ state, records, error, onRetry }: {
  state: HistoryState
  records: AssessmentRecord[]
  error: string | null
  onRetry: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const visibleRecords = expanded ? records : records.slice(0, RECENT_LIMIT)

  return <Card className="foundation-history-card" aria-labelledby="dashboard-history-title">
    <div className="dashboard-history-heading">
      <div><span className="page-eyebrow">SAVED ASSESSMENTS</span><h2 id="dashboard-history-title">Recent history</h2><p>Persisted results associated with your account.</p></div>
      {state === 'loaded' && records.length > 0 && <Badge>{records.length} {records.length === 1 ? 'record' : 'records'}</Badge>}
    </div>
    {state === 'loading'
      ? <LoadingState label="Loading assessment history…" className="dashboard-history-loading" />
      : state === 'error'
        ? <EmptyState title="History is unavailable" description={error ?? 'Assessment history could not be retrieved.'} action={<Button variant="secondary" onClick={onRetry}>Retry history</Button>} />
        : records.length === 0
          ? <EmptyState title="No saved assessments yet" description="Completed assessments associated with your account will appear here." />
          : <>
            <div className="dashboard-history-list">{visibleRecords.map((record) => <HistoryEntry key={record.assessment_id} record={record} />)}</div>
            {records.length > RECENT_LIMIT && <Button variant="ghost" className="dashboard-history-expand" onClick={() => setExpanded((value) => !value)} aria-expanded={expanded}>
              {expanded ? 'Show fewer' : `View all ${records.length} assessments`}{<ChevronDown className={`dashboard-history-expand-icon${expanded ? ' is-expanded' : ''}`} size={15} />}
            </Button>}
          </>}
  </Card>
}
