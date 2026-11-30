import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthContext'
import { AssessmentHistory } from '../components/AssessmentHistory'
import { exercises } from '../data/exercises'
import type { AssessmentRecord, AssessmentResponse } from '../types'
import { DashboardPage, dashboardGreeting } from './DashboardPage'

function record(id: string, exerciseType: string, response: Record<string, unknown>, submittedAt = '2026-11-28T12:30:00+00:00'): AssessmentRecord {
  return {
    assessment_id: id,
    athlete_id: 'athlete-from-api',
    exercise_type: exerciseType,
    submitted_at: submittedAt,
    response: response as unknown as AssessmentResponse,
    configuration: {},
    algorithm_version: null,
    annotated_video_id: null,
    annotated_video_url: null,
  }
}

function renderHistory(records: AssessmentRecord[], state: 'loading' | 'loaded' | 'error' = 'loaded', error: string | null = null): string {
  return renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(AssessmentHistory, { state, records, error, onRetry: () => {} }),
  ))
}

const response = (exerciseType: string, fields: Record<string, unknown> = {}) => ({
  processing_status: 'completed',
  input_filename: 'session-video.mp4',
  exercise_type: exerciseType,
  ...fields,
})

describe('athlete dashboard responsive layout', () => {
  it('keeps all four assessment cards in the dashboard grid', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(AuthProvider, null, createElement(DashboardPage)),
    ))

    expect(html).toContain('class="page-stack foundation-dashboard"')
    expect(html).toContain('Welcome back')
    expect(html).toContain('Loading assessment history')
    for (const exercise of exercises) {
      expect(html).toContain(`href="/assessments/${exercise.key}"`)
    }
  })

  it('uses the saved full name and falls back for missing or email-like profile names', () => {
    expect(dashboardGreeting('  Shivam Kale  ', 'shivamkale1002@example.com')).toBe('Welcome, Shivam Kale')
    expect(dashboardGreeting(null, 'shivamkale1002@example.com')).toBe('Welcome back')
    expect(dashboardGreeting('   ', 'shivamkale1002@example.com')).toBe('Welcome back')
    expect(dashboardGreeting('shivamkale1002', 'shivamkale1002@example.com')).toBe('Welcome back')
    expect(dashboardGreeting('legacy@example.com', 'legacy@example.com')).toBe('Welcome back')
  })

  it('renders an empty state when the API returns no persisted assessments', () => {
    expect(renderHistory([])).toContain('No saved assessments yet')
  })

  it('renders an API failure and a retry action', () => {
    const html = renderHistory([], 'error', 'Assessment history timed out.')
    expect(html).toContain('History is unavailable')
    expect(html).toContain('Assessment history timed out.')
    expect(html).toContain('Retry history')
  })

  it('shows actual push-up repetitions, angle data, status and the persisted record link', () => {
    const item = record('a'.repeat(32), 'push_up', response('push_up', {
      detected_repetitions: 4,
      minimum_elbow_angle_degrees: 82.5,
      maximum_elbow_angle_degrees: 161.2,
    }))
    const html = renderHistory([item])
    expect(html).toContain('href="/results/' + item.assessment_id + '"')
    expect(html).toContain('Push-ups')
    expect(html).toContain('4<small> reps</small>')
    expect(html).toContain('Elbow-angle range 82.5°–161.2°')
    expect(html).toContain('Completed')
    expect(html).toContain('session-video.mp4')
  })

  it('preserves a returned zero count instead of treating it as unavailable', () => {
    const item = record('1'.repeat(32), 'push_up', response('push_up', { detected_repetitions: 0 }))
    const html = renderHistory([item])
    expect(html).toContain('0<small> reps</small>')
    expect(html).toContain('Measurement available')
  })

  it('shows actual curl-up repetitions and handles missing angle summaries as unavailable', () => {
    const item = record('b'.repeat(32), 'curl_up', response('curl_up', {
      accepted_attempt_count: 3,
      accepted_attempts: [],
      measurement_summary: {},
    }))
    const html = renderHistory([item])
    expect(html).toContain('Curl-ups')
    expect(html).toContain('3<small> reps</small>')
    expect(html).toContain('Measurement available')
    expect(html).not.toContain('0°')
  })

  it('shows flight-time jump height only when an accepted attempt contains it', () => {
    const available = record('c'.repeat(32), 'vertical_jump', response('vertical_jump', {
      accepted_attempt_count: 2,
      accepted_attempts: [{ flight_time_height_cm: 32.89 }, { flight_time_height_cm: 41.2 }],
    }))
    const missing = record('d'.repeat(32), 'vertical_jump', response('vertical_jump', {
      accepted_attempt_count: 1,
      accepted_attempts: [{ flight_time_height_cm: null }],
    }))
    const html = renderHistory([available, missing])
    expect(html).toContain('Standing vertical jump')
    expect(html).toContain('41.20<small> cm</small>')
    expect(html).toContain('Experimental flight-time estimate')
    expect(html).toContain('Height unavailable')
    expect(html).toContain('Unavailable')
  })

  it('separates broad-jump pixel displacement from calibrated physical distance', () => {
    const uncalibrated = record('e'.repeat(32), 'standing_broad_jump', response('standing_broad_jump', {
      accepted_attempts: [{ horizontal_displacement_px: 356.03, physical_distance_available: false, distance_cm: null }],
    }))
    const calibrated = record('f'.repeat(32), 'standing_broad_jump', response('standing_broad_jump', {
      accepted_attempts: [{ horizontal_displacement_px: 300, physical_distance_available: true, distance_cm: 243.5, distance_m: 2.435 }],
    }))
    const html = renderHistory([uncalibrated, calibrated])
    expect(html).toContain('356.0<small> px</small>')
    expect(html).toContain('Pixel measurement only; no calibrated physical distance')
    expect(html).toContain('Physical distance unavailable')
    expect(html).toContain('243.5<small> cm</small>')
    expect(html).toContain('Physical distance available')
    expect(html).not.toContain('356.0<small> cm</small>')
  })

  it('keeps long histories compact and offers an expansion action', () => {
    const items = Array.from({ length: 6 }, (_, index) => record(
      String(index).repeat(32), 'push_up', response('push_up', { detected_repetitions: index }),
    ))
    const html = renderHistory(items)
    expect(html).toContain('View all 6 assessments')
    expect(html).toContain('aria-expanded="false"')
    expect(html.match(/class="dashboard-history-entry"/g)).toHaveLength(5)
  })
})
