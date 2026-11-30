import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_ENDPOINTS } from './config'
import { AssessmentApiError, getAdminAssessments, getAdminAthletes, getAdminOverview, getCoachConversations, sendCoachMessage, startCoachConversation, submitAssessment } from './client'
import { CURL_UP_SUBMISSION_CONFIG } from '../data/assessmentConfig'

function protocolResponse(exerciseType = 'curl_up') {
  return {
    status: 'preliminary_unvalidated', processing_status: 'completed',
    input_filename: 'sample.mp4', exercise_type: exerciseType,
    video: { fps: 30, width: 640, height: 480 },
    total_frames_processed: 10, frames_with_detected_poses: 9,
    frames_with_valid_measurements: 8, pose_detection_percentage: 90,
    measurement_coverage_percentage: 80, measurement_quality: {},
    accepted_attempt_count: 1, accepted_attempts: [], rejected_attempt_count: 0,
    rejected_attempts: [], measurement_summary: {}, physical_distance_attempt_count: null,
    physical_distance_available: null, detector_configuration: {},
    annotated_video_available: false, annotated_video_path: null, warnings: [],
  }
}

function pushupResponse() {
  return {
    status: 'preliminary_unvalidated', processing_status: 'completed',
    input_filename: 'sample.mp4', exercise_type: 'push_up',
    video: { fps: 30, width: 640, height: 480 }, total_frames_processed: 10,
    frames_with_detected_poses: 9, frames_with_valid_elbow_angle: 8,
    pose_detection_percentage: 90, detected_repetitions: 1,
    average_elbow_angle_degrees: null, minimum_elbow_angle_degrees: null,
    maximum_elbow_angle_degrees: null, accepted_repetition_timestamps: [],
    rejected_events: [],
  }
}

function videoFile() {
  return new File(['video bytes'], 'sample.mp4', { type: 'video/mp4' })
}

afterEach(() => vi.restoreAllMocks())

describe('assessment API client', () => {
  it.each([
    ['pushups', API_ENDPOINTS.assessments.pushups, pushupResponse(), undefined],
    ['curlups', API_ENDPOINTS.assessments.curlups, protocolResponse('curl_up'), CURL_UP_SUBMISSION_CONFIG],
    ['vertical-jumps', API_ENDPOINTS.assessments.verticalJumps, protocolResponse('vertical_jump'), undefined],
    ['broad-jumps', API_ENDPOINTS.assessments.broadJumps, protocolResponse('standing_broad_jump'), undefined],
  ] as const)('posts video to %s with the matching response contract', async (exercise, endpoint, body, config) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200, headers: { 'X-Assessment-ID': 'a'.repeat(32) } }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await submitAssessment(exercise, videoFile(), config)

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(endpoint)
    expect(init.method).toBe('POST')
    expect(init.headers).toBeUndefined()
    expect(init.body).toBeInstanceOf(FormData)
    expect((init.body as FormData).get('video')).toBeInstanceOf(File)
    expect((init.body as FormData).has('config_json')).toBe(config !== undefined)
    expect(result.response.exercise_type).toBe(body.exercise_type)
    expect(result.assessmentId).toBe('a'.repeat(32))
    expect(init.credentials).toBe('include')
    expect((init.headers as Record<string, string> | undefined)?.['X-Demo-User-ID']).toBeUndefined()
    expect((init.headers as Record<string, string> | undefined)?.['X-Demo-Role']).toBeUndefined()
  })

  it('sends curl-up thresholds and broad-jump calibration as JSON form fields', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(protocolResponse('curl_up')), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(protocolResponse('standing_broad_jump')), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const curlConfig = CURL_UP_SUBMISSION_CONFIG
    const broadConfig = {
      reference_endpoint_a_x_px: 12, reference_endpoint_a_y_px: 200,
      reference_endpoint_b_x_px: 212, reference_endpoint_b_y_px: 200,
      reference_length_m: 2,
    }

    await submitAssessment('curlups', videoFile(), curlConfig)
    await submitAssessment('broad-jumps', videoFile(), broadConfig)

    const curlForm = fetchMock.mock.calls[0][1]?.body as FormData
    const broadForm = fetchMock.mock.calls[1][1]?.body as FormData
    expect(JSON.parse(String(curlForm.get('config_json')))).toEqual(curlConfig)
    expect(JSON.parse(String(curlForm.get('config_json')))).toEqual({ extended_angle_deg: 115, flexed_angle_deg: 100 })
    expect(JSON.parse(String(broadForm.get('config_json')))).toEqual(broadConfig)
  })

  it('reports backend validation errors and handles non-JSON error bodies', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: [{ loc: ['extended_angle_deg'], msg: 'invalid threshold' }] }), { status: 422 }))
      .mockResolvedValueOnce(new Response('service unavailable', { status: 503 })))

    await expect(submitAssessment('curlups', videoFile(), { extended_angle_deg: 150, flexed_angle_deg: 100 }))
      .rejects.toMatchObject({ name: 'AssessmentApiError', status: 422, message: 'extended_angle_deg: invalid threshold' })
    await expect(submitAssessment('pushups', videoFile()))
      .rejects.toBeInstanceOf(AssessmentApiError)
  })

  it('rejects malformed successful responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"processing_status":"completed"}', { status: 200 })))
    await expect(submitAssessment('pushups', videoFile()))
      .rejects.toMatchObject({ name: 'AssessmentApiError', message: 'The assessment server response did not match the expected API schema.' })
  })

  it('retrieves athlete and admin history from persisted API endpoints', async () => {
    const records = [{ assessment_id: 'a'.repeat(32), athlete_id: 'athlete@example.test' }]
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(records), { status: 200 })))
    vi.stubGlobal('fetch', fetchMock)
    const { getAthleteAssessmentHistory, getAdminAssessmentHistory } = await import('./client')
    await expect(getAthleteAssessmentHistory()).resolves.toEqual(records)
    await expect(getAdminAssessmentHistory()).resolves.toEqual(records)
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include')
    expect(fetchMock.mock.calls[1][1]?.credentials).toBe('include')
    expect(fetchMock.mock.calls[0][1]?.headers).toBeUndefined()
    expect(fetchMock.mock.calls[1][1]?.headers).toBeUndefined()
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('retrieves an individual persisted assessment using the authenticated API client', async () => {
    const assessmentId = 'b'.repeat(32)
    const record = { assessment_id: assessmentId, submitted_at: '2026-11-30T10:00:00Z', exercise_type: 'push_up', response: pushupResponse() }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(record), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { getAssessmentRecord } = await import('./client')

    await expect(getAssessmentRecord(assessmentId)).resolves.toEqual(record)
    expect(fetchMock).toHaveBeenCalledWith(`${API_ENDPOINTS.assessments.history}/${assessmentId}`, expect.objectContaining({ credentials: 'include' }))
  })

  it('times out stalled history requests with a message that assessment uploads remain available', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abortError))
    const { getAthleteAssessmentHistory } = await import('./client')
    await expect(getAthleteAssessmentHistory()).rejects.toMatchObject({
      name: 'AssessmentApiError',
      message: expect.stringContaining('You can still submit an assessment.'),
    })
  })

  it('uses cookie-authenticated, filtered and paginated admin endpoints', async () => {
    const page = { items: [{ athlete_id: 'athlete-1' }], page: 2, page_size: 10, total: 21 }
    const overview = { total_athletes: 1, total_assessments: 2, assessment_breakdown: [], recent_assessments: [], recently_registered_athletes: [], system_status: { api: 'available', database: 'available', pose_model: 'unavailable' } }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(overview), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...page, items: [{ assessment_id: 'abc' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(getAdminOverview()).resolves.toEqual(overview)
    await expect(getAdminAthletes({ page: 2, pageSize: 10, search: 'Avery', sport: 'football', profileStatus: 'complete' })).resolves.toMatchObject({ total: 21 })
    await expect(getAdminAssessments({ page: 2, pageSize: 10, exerciseType: 'push_up', search: 'Avery', sort: 'oldest' })).resolves.toMatchObject({ total: 21 })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      API_ENDPOINTS.admin.overview,
      `${API_ENDPOINTS.admin.athletes}?page=2&page_size=10&search=Avery&sport=football&profile_status=complete`,
      `${API_ENDPOINTS.admin.assessments}?page=2&page_size=10&exercise_type=push_up&search=Avery&sort=oldest`,
    ])
    for (const [, init] of fetchMock.mock.calls) expect(init?.credentials).toBe('include')
  })
})

describe('AI Coach API client', () => {
  const conversation = {
    conversation_id: 'a'.repeat(32), title: 'New conversation', assessment_id: null,
    created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', message_count: 0, messages: [],
  }

  it('loads persisted conversation lists with cookie credentials and validates the response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify([conversation]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(getCoachConversations()).resolves.toHaveLength(1)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'include' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify([{ title: 'malformed' }]), { status: 200 })))
    await expect(getCoachConversations()).rejects.toThrow('did not match the expected response')
  })

  it('starts a contextual conversation with only the persisted assessment identifier', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ...conversation, assessment_id: 'b'.repeat(32) }), { status: 201 }))
    vi.stubGlobal('fetch', fetchMock)
    await startCoachConversation('b'.repeat(32))
    const init = fetchMock.mock.calls[0][1] as RequestInit
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ assessment_id: 'b'.repeat(32) })
  })

  it('sends messages using authenticated JSON requests and reports backend errors', async () => {
    const message = { message_id: 'c'.repeat(32), role: 'assistant', content: 'General guidance.', created_at: '2026-11-30T10:00:00Z' }
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ user_message: { ...message, role: 'user' }, assistant_message: message }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: 'AI Coach is busy.' }), { status: 429 })))
    const response = await sendCoachMessage('a'.repeat(32), 'Hello')
    expect(response.assistant_message.content).toBe('General guidance.')
    await expect(sendCoachMessage('a'.repeat(32), 'Hello')).rejects.toThrow('AI Coach is busy.')
  })
})
