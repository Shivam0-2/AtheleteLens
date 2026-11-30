import { CheckCircle2, CircleX } from 'lucide-react'

interface AttemptListProps {
  accepted?: Array<Record<string, unknown>>
  rejected?: Array<Record<string, unknown>>
  exerciseType?: string
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return 'Unavailable'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  if (typeof value === 'string') return value.replaceAll('_', ' ')
  if (typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

function timestamp(value: unknown): string | null {
  return typeof value === 'number' && Number.isFinite(value) ? `${(value / 1000).toFixed(2)} s` : null
}

function eventTiming(item: Record<string, unknown>): string | null {
  const start = timestamp(item.attempt_start_timestamp_ms ?? item.start_timestamp_ms ?? item.timestamp_ms)
  const end = timestamp(item.landing_timestamp_ms ?? item.end_timestamp_ms ?? item.accepted_on_timestamp_ms)
  const milestoneTimes = [
    typeof item.takeoff_timestamp_ms === 'number' ? `Takeoff ${timestamp(item.takeoff_timestamp_ms)}` : null,
    typeof item.landing_timestamp_ms === 'number' ? `Landing ${timestamp(item.landing_timestamp_ms)}` : null,
  ].filter((value): value is string => Boolean(value))
  const times = start && end ? `${start} → ${end}` : milestoneTimes.length ? milestoneTimes.join(' · ') : start ?? end
  const frameMilestones = [
    typeof item.takeoff_frame_number === 'number' ? `Takeoff frame ${item.takeoff_frame_number}` : null,
    typeof item.landing_frame_number === 'number' ? `Landing frame ${item.landing_frame_number}` : null,
  ].filter((value): value is string => Boolean(value))
  const frame = frameMilestones.length ? frameMilestones.join(' · ') : typeof item.accepted_on_frame_number === 'number'
    ? `Frame ${item.accepted_on_frame_number}`
    : typeof item.frame_number === 'number' ? `Frame ${item.frame_number}` : null
  const detail = [times || null, frame].filter((value): value is string => Boolean(value)).join(' · ')
  return detail || null
}

function acceptedMeasurement(item: Record<string, unknown>, exerciseType?: string): string {
  if (exerciseType === 'standing_broad_jump') {
    if (item.physical_distance_available === true && typeof item.distance_cm === 'number') {
      const meters = typeof item.distance_m === 'number' ? ` · ${item.distance_m.toFixed(3)} m` : ''
      return `${item.distance_cm.toFixed(1)} cm${meters}`
    }
    return typeof item.horizontal_displacement_px === 'number'
      ? `${item.horizontal_displacement_px.toFixed(1)} px · physical distance unavailable`
      : 'Physical distance unavailable'
  }
  if (exerciseType === 'vertical_jump') {
    return typeof item.flight_time_height_cm === 'number'
      ? `${item.flight_time_height_cm.toFixed(2)} cm · flight-time estimate`
      : 'Height unavailable'
  }
  if (typeof item.duration_seconds === 'number') return `${item.duration_seconds.toFixed(2)} s`
  return 'Accepted'
}

function EventRows({ items, rejected = false, exerciseType }: { items: Array<Record<string, unknown>>; rejected?: boolean; exerciseType?: string }) {
  if (!items.length) return <div className="list-empty">No {rejected ? 'rejected' : 'accepted'} events reported.</div>
  return <div className="attempt-rows">{items.map((item, index) => {
    const timing = eventTiming(item)
    const label = item.attempt_number
      ? `Attempt ${item.attempt_number}`
      : item.repetition_number
        ? `Repetition ${item.repetition_number}`
        : rejected ? `Rejected cycle ${index + 1}` : `Attempt ${index + 1}`
    return <article key={`${String(item.attempt_number ?? item.repetition_number ?? item.start_timestamp_ms ?? index)}-${index}`} className="attempt-row">
      <div className={`attempt-status ${rejected ? 'attempt-rejected' : ''}`} aria-label={rejected ? 'Rejected' : 'Accepted'}>{rejected ? <CircleX size={17} /> : <CheckCircle2 size={17} />}</div>
      <div className="attempt-main"><strong>{label}</strong><span>{rejected ? displayValue(item.reason) : acceptedMeasurement(item, exerciseType)}</span>{timing && <small>{timing}</small>}</div>
      {rejected && !timing && <div className="attempt-value">Rejected</div>}
    </article>
  })}</div>
}

export function AttemptList({ accepted = [], rejected = [], exerciseType }: AttemptListProps) {
  return <div className="attempt-list">
    <section aria-label="Accepted events"><h3>Accepted <span>{accepted.length}</span></h3><EventRows items={accepted} exerciseType={exerciseType} /></section>
    <section aria-label="Rejected events"><h3>Rejected <span className="muted-count">{rejected.length}</span></h3><EventRows items={rejected} rejected exerciseType={exerciseType} /></section>
  </div>
}
