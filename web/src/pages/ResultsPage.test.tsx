import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthContext'
import { ResultsPage } from './ResultsPage'
import type { AssessmentResponse, ProtocolAssessmentResponse, PushUpAssessmentResponse } from '../types'

const pushUpResponse: PushUpAssessmentResponse = {
  processing_status: 'completed', input_filename: 'pushup.mp4', exercise_type: 'push_up',
  video: { fps: 24, width: 1920, height: 1080 }, total_frames_processed: 325,
  frames_with_detected_poses: 325, frames_with_valid_elbow_angle: 320,
  measurement_coverage_percentage: 98.46, pose_detection_percentage: 100,
  detected_repetitions: 4, average_elbow_angle_degrees: 111,
  minimum_elbow_angle_degrees: 72, maximum_elbow_angle_degrees: 164,
  accepted_repetition_timestamps: [{ repetition_number: 1, start_timestamp_ms: 500, end_timestamp_ms: 1400, duration_seconds: .9 }],
  rejected_events: [{ event_type: 'rejected', start_timestamp_ms: 1800, end_timestamp_ms: 1900, reason: 'too_short' }],
  measurement_summary: {}, annotated_video_available: true,
  annotated_video_url: '/api/v1/assessments/annotated-videos/0123456789abcdef0123456789abcdef',
  annotated_video_path: null, warnings: ['Low visibility in a small number of frames.'],
}

function protocolResponse(exerciseType: ProtocolAssessmentResponse['exercise_type'], overrides: Partial<ProtocolAssessmentResponse> = {}): ProtocolAssessmentResponse {
  return {
    processing_status: 'completed', input_filename: 'sample.mp4', exercise_type: exerciseType,
    video: { fps: 30, width: 640, height: 360 }, total_frames_processed: 100,
    frames_with_detected_poses: 94, frames_with_valid_measurements: 90,
    measurement_coverage_percentage: 90, pose_detection_percentage: 94,
    measurement_quality: {}, accepted_attempt_count: 1, accepted_attempts: [],
    rejected_attempt_count: 0, rejected_attempts: [], measurement_summary: {},
    physical_distance_attempt_count: null, physical_distance_available: null,
    detector_configuration: {}, annotated_video_available: false,
    annotated_video_path: null, warnings: [], ...overrides,
  }
}

function render(responseValue?: AssessmentResponse, pathname = '/results', recordId?: string): string {
  return renderToStaticMarkup(createElement(
    MemoryRouter,
    { initialEntries: [{ pathname, state: responseValue ? { response: responseValue, recordId } : undefined }] },
    createElement(AuthProvider, null,
      createElement(Routes, null,
        createElement(Route, { path: '/results', element: createElement(ResultsPage) }),
        createElement(Route, { path: '/results/:recordId', element: createElement(ResultsPage) }),
      ),
    ),
  ))
}

describe('assessment results by exercise', () => {
  it('presents push-up repetitions, elbow range, events, quality and warnings', () => {
    const html = render(pushUpResponse)
    expect(html).toContain('Accepted repetitions')
    expect(html).toContain('>4<')
    expect(html).toContain('Average elbow angle')
    expect(html).toContain('72°–164°')
    expect(html).toContain('Accepted and rejected repetitions')
    expect(html).toContain('0.50 s → 1.40 s')
    expect(html).toContain('too_short')
    expect(html).toContain('Low visibility in a small number of frames.')
    expect(html).toContain('not a confidence score or probability of correctness')
    expect(html).toContain('98.5%')
  })

  it('presents curl-up repetition and actual included-angle measurements', () => {
    const response = protocolResponse('curl_up', {
      accepted_attempt_count: 3,
      accepted_attempts: [{ repetition_number: 1, duration_seconds: 1.24 }],
      measurement_summary: { average_included_angle_deg: 108.02 },
      detector_configuration: { extended_angle_deg: 115, flexed_angle_deg: 100, confirmation_frames: 2 },
    })
    const html = render(response)
    expect(html).toContain('Accepted repetitions')
    expect(html).toContain('>3<')
    expect(html).toContain('Average shoulder–hip–knee angle')
    expect(html).toContain('108.0')
    expect(html).not.toContain('extended_angle_deg')
    expect(html).not.toContain('flexed_angle_deg')
  })

  it('presents vertical-jump flight-time height with its experimental label', () => {
    const response = protocolResponse('vertical_jump', {
      accepted_attempt_count: 2,
      accepted_attempts: [{ attempt_number: 1, flight_time_height_cm: 31.42 }, { attempt_number: 2, flight_time_height_cm: 34.08 }],
    })
    const html = render(response)
    expect(html).toContain('Flight-time height estimate')
    expect(html).toContain('34.08')
    expect(html).toContain('cm')
    expect(html).toContain('experimental')
    expect(html).toContain('31.42 cm · flight-time estimate')
    expect(html).toContain('not force-plate measurements')
  })

  it('presents calibrated broad-jump distance in physical units', () => {
    const response = protocolResponse('standing_broad_jump', {
      physical_distance_available: true,
      physical_distance_attempt_count: 1,
      accepted_attempts: [{ attempt_number: 1, horizontal_displacement_px: 240, physical_distance_available: true, distance_m: 2.4, distance_cm: 240 }],
      measurement_summary: { calibration: { status: 'valid', explanation: 'Reference accepted', pixels_per_meter: 100, reference_length_m: 2 } },
    })
    const html = render(response)
    expect(html).toContain('Calibrated horizontal distance')
    expect(html).toContain('240.0')
    expect(html).toContain('cm')
    expect(html).toContain('2.400 m')
    expect(html).toContain('Physical distance available')
  })

  it('keeps uncalibrated broad-jump displacement in pixels and reports physical distance unavailable', () => {
    const response = protocolResponse('standing_broad_jump', {
      physical_distance_available: false,
      accepted_attempts: [{ attempt_number: 1, horizontal_displacement_px: 356.03, physical_distance_available: false, distance_cm: null, distance_m: null }],
    })
    const html = render(response)
    expect(html).toContain('356.03')
    expect(html).toContain('px')
    expect(html).toContain('Physical distance unavailable')
    expect(html).not.toContain('356.03 cm')
  })

  it('shows unavailable optional measurements rather than substituting zero', () => {
    const html = render({ ...pushUpResponse, average_elbow_angle_degrees: null, measurement_coverage_percentage: undefined, annotated_video_available: false, annotated_video_url: null })
    expect(html).toContain('Unavailable')
    expect(html).toContain('Annotated video unavailable')
    expect(html).not.toContain('0.0%')
  })
})

describe('video, persisted details, and future coach context', () => {
  it('renders the API MP4 URL in the responsive native player', () => {
    const html = render(pushUpResponse)
    expect(html).toContain('<video')
    expect(html).toContain('controls')
    expect(html).toMatch(/playsinline/i)
    expect(html).toContain('src="/api/v1/assessments/annotated-videos/0123456789abcdef0123456789abcdef"')
    expect(html).toContain('type="video/mp4"')
    expect(html).toContain('results-video-player')
  })

  it('shows a useful unavailable state instead of a player when no annotated video exists', () => {
    const html = render({ ...pushUpResponse, annotated_video_available: false, annotated_video_url: null })
    expect(html).not.toContain('<video')
    expect(html).toContain('Annotated video unavailable')
  })

  it('renders persisted assessment detail routes and keeps raw details collapsed', () => {
    const html = render(pushUpResponse, `/results/${'a'.repeat(32)}`, 'a'.repeat(32))
    expect(html).toContain('ASSESSMENT DETAILS')
    expect(html).toContain('Assessment ID')
    expect(html).toContain('View assessment response details')
    expect(html).toContain('<details')
    expect(html).toContain('push_up')
  })

  it('shows a loading state for a persisted detail route before its record arrives', () => {
    const html = render(undefined, `/results/${'c'.repeat(32)}`)
    expect(html).toContain('Loading the saved assessment…')
  })

  it('links to the AI Coach with only the saved assessment ID as context', () => {
    const html = render(pushUpResponse, '/results', 'a'.repeat(32))
    expect(html).toContain('Ask AI Coach about this assessment')
    expect(html).toContain(`/coach?assessment_id=${'a'.repeat(32)}`)
    expect(html).toContain('verifying it belongs to your account')
  })
})

describe('results design tokens and responsive styles', () => {
  it('uses semantic theme tokens and includes responsive result layouts', () => {
    const html = render(pushUpResponse)
    expect(html).toContain('foundation-results')
    expect(html).toContain('results-overview-grid')
    expect(html).toContain('results-event-quality-grid')
    expect(html).toContain('results-video-player')
  })
})
