import { API_ENDPOINTS } from './config'
import type {
  AdminAssessmentDetail, AdminAssessmentItem, AdminAthlete, AdminAthleteDetail,
  AdminOverview, AdminPage, AssessmentRecord, AssessmentResponse, AthleteProfile,
  AthleteProfileCompletion, AthleteProfileUpdate, CoachConversation, CoachConversationSummary,
  CoachMessage, CoachMessageSubmission, ExerciseKey,
} from '../types'

export interface AuthUser {
  id: string
  email: string
  role: 'athlete' | 'admin'
  is_active: boolean
  email_verified_at: string | null
  profile_completion_status?: 'incomplete' | 'complete'
}

export type OTPPurpose = 'registration' | 'login'
export interface OTPChallenge { challenge_id: string; message: string }
export interface OTPVerification { message: string; user: AuthUser }

export class ApiError extends Error {
  readonly status?: number
  readonly detail?: unknown

  constructor(message: string, status?: number, detail?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

export class AssessmentApiError extends ApiError {
  constructor(message: string, status?: number, detail?: unknown) {
    super(message, status, detail)
    this.name = 'AssessmentApiError'
  }
}

type ErrorConstructor = new (message: string, status?: number, detail?: unknown) => ApiError

export interface AssessmentSubmission {
  response: AssessmentResponse
  assessmentId: string | null
}

const HISTORY_REQUEST_TIMEOUT_MS = 10_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAuthUser(value: unknown): value is AuthUser {
  return isRecord(value)
    && typeof value.id === 'string' && typeof value.email === 'string'
    && (value.role === 'athlete' || value.role === 'admin')
    && typeof value.is_active === 'boolean'
    && (value.email_verified_at === null || typeof value.email_verified_at === 'string')
    && (value.profile_completion_status === undefined
      || value.profile_completion_status === 'incomplete' || value.profile_completion_status === 'complete')
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

/** Runtime-check the fields shared by both Pydantic assessment response contracts. */
export function isAssessmentResponse(value: unknown): value is AssessmentResponse {
  if (!isRecord(value) || typeof value.processing_status !== 'string'
      || typeof value.input_filename !== 'string' || typeof value.exercise_type !== 'string'
      || !isRecord(value.video) || !isNumber(value.video.fps)
      || !isNumber(value.video.width) || !isNumber(value.video.height)
      || !isNumber(value.total_frames_processed) || !isNumber(value.frames_with_detected_poses)
      || !isNumber(value.pose_detection_percentage)) return false

  if (value.warnings !== undefined && !isStringArray(value.warnings)) return false

  if (value.exercise_type === 'push_up') {
    return isNumber(value.detected_repetitions)
      && isNumber(value.frames_with_valid_elbow_angle)
      && (value.average_elbow_angle_degrees === null || isNumber(value.average_elbow_angle_degrees))
      && (value.minimum_elbow_angle_degrees === null || isNumber(value.minimum_elbow_angle_degrees))
      && (value.maximum_elbow_angle_degrees === null || isNumber(value.maximum_elbow_angle_degrees))
      && Array.isArray(value.accepted_repetition_timestamps)
      && Array.isArray(value.rejected_events)
  }

  return (value.exercise_type === 'curl_up' || value.exercise_type === 'vertical_jump'
      || value.exercise_type === 'standing_broad_jump')
    && isNumber(value.frames_with_valid_measurements)
    && isNumber(value.measurement_coverage_percentage)
    && isRecord(value.measurement_quality)
    && isNumber(value.accepted_attempt_count)
    && Array.isArray(value.accepted_attempts)
    && isNumber(value.rejected_attempt_count)
    && Array.isArray(value.rejected_attempts)
    && isRecord(value.measurement_summary)
    && isRecord(value.detector_configuration)
    && typeof value.annotated_video_available === 'boolean'
    && (typeof value.annotated_video_path === 'string' || value.annotated_video_path === null)
    && (value.annotated_video_url === undefined || typeof value.annotated_video_url === 'string' || value.annotated_video_url === null)
}

function describeErrorDetail(detail: unknown): string | null {
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail)) {
    const messages = detail.flatMap((entry) => {
      if (!isRecord(entry)) return []
      const message = typeof entry.msg === 'string' ? entry.msg : null
      const location = Array.isArray(entry.loc) ? entry.loc.map(String).join(' → ') : ''
      return message ? [`${location ? `${location}: ` : ''}${message}`] : []
    })
    if (messages.length) return messages.join('; ')
  }
  return null
}

async function readError(response: Response, ErrorType: ErrorConstructor): Promise<ApiError> {
  const text = await response.text().catch(() => '')
  let body: unknown
  if (text) {
    try { body = JSON.parse(text) as unknown } catch { body = text }
  }
  const detail = isRecord(body) ? body.detail : body
  const detailMessage = describeErrorDetail(detail)
  const statusMessage: Record<number, string> = {
    400: 'The code could not be verified. It may be incorrect, expired, or already used.',
    401: 'Your session is missing or has expired. Sign in to continue.',
    403: 'This account is not authorized to access this resource.',
    413: 'The video exceeds the server upload limit.',
    415: 'This video format is not supported by the assessment service.',
    422: 'The request or assessment configuration was not accepted.',
    429: 'Please wait before requesting another verification code.',
    503: 'The requested service is temporarily unavailable.',
  }
  const message = detailMessage ?? statusMessage[response.status]
    ?? `The API request failed with HTTP ${response.status}.`
  return new ErrorType(message, response.status, detail)
}

/** All API traffic carries the browser-managed HTTP-only session cookie. */
async function apiRequest(url: string, init: RequestInit = {}, ErrorType: ErrorConstructor = ApiError): Promise<Response> {
  let response: Response
  try {
    response = await fetch(url, { ...init, credentials: 'include' })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    throw new ErrorType(error instanceof Error ? `Could not reach the API: ${error.message}` : 'Could not reach the API.')
  }
  if (response.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('athletelens:auth-expired'))
  }
  if (!response.ok) throw await readError(response, ErrorType)
  return response
}

async function readJson<T>(response: Response, errorMessage: string, ErrorType: ErrorConstructor = ApiError): Promise<T> {
  try { return await response.json() as T } catch {
    throw new ErrorType(errorMessage, response.status)
  }
}

function jsonRequest(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

export async function requestOTP(email: string, purpose: OTPPurpose): Promise<OTPChallenge> {
  const response = await apiRequest(API_ENDPOINTS.auth.otpRequest, jsonRequest({ email, purpose }))
  const payload = await readJson<unknown>(response, 'The verification service returned invalid JSON.')
  if (!isRecord(payload) || typeof payload.challenge_id !== 'string' || typeof payload.message !== 'string') {
    throw new ApiError('The verification service response did not match the expected API schema.', response.status, payload)
  }
  return payload as unknown as OTPChallenge
}

export async function verifyOTP(input: { challenge_id: string; email: string; purpose: OTPPurpose; code: string }): Promise<OTPVerification> {
  const response = await apiRequest(API_ENDPOINTS.auth.otpVerify, jsonRequest(input))
  const payload = await readJson<unknown>(response, 'The verification service returned invalid JSON.')
  if (!isRecord(payload) || typeof payload.message !== 'string' || !isAuthUser(payload.user)) {
    throw new ApiError('The authentication service response did not match the expected API schema.', response.status, payload)
  }
  return payload as unknown as OTPVerification
}

let currentUserRequest: Promise<AuthUser> | null = null
export async function getCurrentUser(): Promise<AuthUser> {
  if (!currentUserRequest) {
    const pending = apiRequest(API_ENDPOINTS.auth.me)
      .then(async (response) => {
        const payload = await readJson<unknown>(response, 'The session service returned invalid JSON.')
        if (!isAuthUser(payload)) throw new ApiError('The session response did not match the expected API schema.', response.status, payload)
        return payload
      })
    currentUserRequest = pending.finally(() => { currentUserRequest = null })
  }
  return currentUserRequest
}

export async function logoutSession(): Promise<void> {
  const response = await apiRequest(API_ENDPOINTS.auth.logout, { method: 'POST' })
  const payload = await readJson<unknown>(response, 'The logout service returned invalid JSON.')
  if (!isRecord(payload) || typeof payload.message !== 'string') {
    throw new ApiError('The logout service response did not match the expected API schema.', response.status, payload)
  }
}

function isAthleteProfile(value: unknown): value is AthleteProfile {
  if (!isRecord(value) || typeof value.full_name !== 'string'
      || !(value.height_cm === null || typeof value.height_cm === 'number' || typeof value.height_cm === 'string')
      || !(value.weight_kg === null || typeof value.weight_kg === 'number' || typeof value.weight_kg === 'string')
      || !(value.years_of_experience === null || typeof value.years_of_experience === 'number')
      || !(value.fitness_goals === null || isStringArray(value.fitness_goals))) return false
  const textKeys = ['date_of_birth', 'gender', 'dominant_hand', 'fitness_experience_level', 'primary_sport', 'secondary_sport', 'playing_position', 'training_frequency', 'profile_photo_url', 'created_at', 'updated_at']
  return textKeys.every((key) => value[key] === null || typeof value[key] === 'string')
}

export async function getAthleteProfile(): Promise<AthleteProfile> {
  const response = await apiRequest(API_ENDPOINTS.athleteProfile.profile)
  const payload = await readJson<unknown>(response, 'The athlete profile service returned invalid JSON.')
  if (!isAthleteProfile(payload)) throw new ApiError('The athlete profile response did not match the expected API schema.', response.status, payload)
  return payload
}

export async function getAthleteProfileCompletion(): Promise<AthleteProfileCompletion> {
  const response = await apiRequest(API_ENDPOINTS.athleteProfile.completion)
  const payload = await readJson<unknown>(response, 'The profile completion service returned invalid JSON.')
  if (!isRecord(payload) || !isNumber(payload.completion_percentage) || typeof payload.is_complete !== 'boolean'
      || !isStringArray(payload.completed_fields) || !isStringArray(payload.missing_required_fields)
      || !isStringArray(payload.missing_recommended_fields)) {
    throw new ApiError('The profile completion response did not match the expected API schema.', response.status, payload)
  }
  return payload as unknown as AthleteProfileCompletion
}

export async function updateAthleteProfile(profile: AthleteProfileUpdate): Promise<AthleteProfile> {
  const response = await apiRequest(API_ENDPOINTS.athleteProfile.profile, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile),
  })
  const payload = await readJson<unknown>(response, 'The athlete profile service returned invalid JSON.')
  if (!isAthleteProfile(payload)) throw new ApiError('The saved profile response did not match the expected API schema.', response.status, payload)
  return payload
}

function isCoachMessage(value: unknown): value is CoachMessage {
  return isRecord(value)
    && typeof value.message_id === 'string'
    && (value.role === 'user' || value.role === 'assistant')
    && typeof value.content === 'string'
    && typeof value.created_at === 'string'
}

function isCoachConversationSummary(value: unknown): value is CoachConversationSummary {
  return isRecord(value)
    && typeof value.conversation_id === 'string'
    && typeof value.title === 'string'
    && (typeof value.assessment_id === 'string' || value.assessment_id === null)
    && typeof value.created_at === 'string'
    && typeof value.updated_at === 'string'
    && isNumber(value.message_count)
}

function isCoachConversation(value: unknown): value is CoachConversation {
  if (!isRecord(value) || !isCoachConversationSummary(value)) return false
  const messages = value.messages
  return Array.isArray(messages) && messages.every(isCoachMessage)
}

export async function getCoachConversations(): Promise<CoachConversationSummary[]> {
  const response = await apiRequest(API_ENDPOINTS.coach.conversations)
  const payload = await readJson<unknown>(response, 'The AI Coach conversation list was invalid.')
  if (!Array.isArray(payload) || !payload.every(isCoachConversationSummary)) {
    throw new ApiError('The AI Coach conversation list did not match the expected response.')
  }
  return payload
}

export async function getCoachConversation(conversationId: string): Promise<CoachConversation> {
  const response = await apiRequest(`${API_ENDPOINTS.coach.conversations}/${encodeURIComponent(conversationId)}`)
  const payload = await readJson<unknown>(response, 'The AI Coach conversation response was invalid.')
  if (!isCoachConversation(payload)) throw new ApiError('The AI Coach conversation did not match the expected response.')
  return payload
}

export async function startCoachConversation(assessmentId?: string | null): Promise<CoachConversation> {
  const response = await apiRequest(API_ENDPOINTS.coach.conversations, jsonRequest({ assessment_id: assessmentId ?? null }))
  const payload = await readJson<unknown>(response, 'The AI Coach conversation response was invalid.')
  if (!isCoachConversation(payload)) throw new ApiError('The AI Coach conversation did not match the expected response.')
  return payload
}

export async function sendCoachMessage(conversationId: string, content: string): Promise<CoachMessageSubmission> {
  const response = await apiRequest(
    `${API_ENDPOINTS.coach.conversations}/${encodeURIComponent(conversationId)}/messages`,
    jsonRequest({ content }),
  )
  const payload = await readJson<unknown>(response, 'The AI Coach message response was invalid.')
  if (!isRecord(payload) || !isCoachMessage(payload.user_message) || !isCoachMessage(payload.assistant_message)) {
    throw new ApiError('The AI Coach message did not match the expected response.')
  }
  return payload as unknown as CoachMessageSubmission
}

/** Upload one video and optional exercise configuration to its existing API route. */
export async function submitAssessment(
  exercise: ExerciseKey,
  video: File,
  config?: Record<string, unknown>,
): Promise<AssessmentSubmission> {
  if (exercise === 'curlups') {
    const extended = config?.extended_angle_deg
    const flexed = config?.flexed_angle_deg
    if (typeof extended !== 'number' || typeof flexed !== 'number'
        || !Number.isFinite(extended) || !Number.isFinite(flexed)
        || flexed < 0 || extended > 180 || flexed >= extended) {
      throw new AssessmentApiError('Curl-up requires valid extended and flexed angle thresholds (0 ≤ flexed < extended ≤ 180 degrees).')
    }
  }

  const form = new FormData()
  form.append('video', video, video.name)
  if (config !== undefined) form.append('config_json', JSON.stringify(config))

  const endpointKey = {
    pushups: 'pushups',
    curlups: 'curlups',
    'vertical-jumps': 'verticalJumps',
    'broad-jumps': 'broadJumps',
  } as const
  const response = await apiRequest(API_ENDPOINTS.assessments[endpointKey[exercise]], {
    method: 'POST',
    body: form,
  }, AssessmentApiError)
  const payload = await readJson<unknown>(response, 'The assessment server returned an invalid JSON response.', AssessmentApiError)
  if (!isAssessmentResponse(payload)) {
    throw new AssessmentApiError('The assessment server response did not match the expected API schema.', response.status, payload)
  }
  const expectedType = {
    pushups: 'push_up',
    curlups: 'curl_up',
    'vertical-jumps': 'vertical_jump',
    'broad-jumps': 'standing_broad_jump',
  } as const
  if (payload.exercise_type !== expectedType[exercise]) {
    throw new AssessmentApiError('The assessment server returned a response for a different exercise.', response.status, payload)
  }
  return { response: payload, assessmentId: response.headers.get('X-Assessment-ID') }
}

async function fetchRecords(url: string): Promise<AssessmentRecord[]> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), HISTORY_REQUEST_TIMEOUT_MS)
  try {
    const response = await apiRequest(url, { signal: controller.signal }, AssessmentApiError)
    const payload = await readJson<unknown>(response, 'The history service returned invalid JSON.', AssessmentApiError)
    if (!Array.isArray(payload)) throw new AssessmentApiError('The history response did not match the expected schema.', response.status)
    return payload as AssessmentRecord[]
  } catch (error) {
    if (error instanceof AssessmentApiError) throw error
    if (controller.signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
      throw new AssessmentApiError('Assessment history timed out or is unavailable. You can still submit an assessment.')
    }
    if (error instanceof ApiError) throw error
    throw new AssessmentApiError('Could not retrieve assessment history from the API. You can still submit an assessment.')
  } finally {
    clearTimeout(timeoutId)
  }
}

export function getAthleteAssessmentHistory(): Promise<AssessmentRecord[]> {
  return fetchRecords(API_ENDPOINTS.assessments.history)
}

export function getAdminAssessmentHistory(): Promise<AssessmentRecord[]> {
  return fetchRecords(API_ENDPOINTS.assessments.adminHistory)
}

export async function getAssessmentRecord(assessmentId: string): Promise<AssessmentRecord> {
  const response = await apiRequest(`${API_ENDPOINTS.assessments.history}/${encodeURIComponent(assessmentId)}`, {}, AssessmentApiError)
  return readJson<AssessmentRecord>(response, 'The assessment record response was invalid.', AssessmentApiError)
}

function adminUrl(path: string, values: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && String(value).trim() !== '') query.set(key, String(value))
  }
  return query.size ? `${path}?${query.toString()}` : path
}

async function adminJson<T>(url: string, errorText: string): Promise<T> {
  const response = await apiRequest(url, {}, AssessmentApiError)
  return readJson<T>(response, errorText, AssessmentApiError)
}

function isPage<T>(value: unknown): value is AdminPage<T> {
  return isRecord(value) && Array.isArray(value.items)
    && Number.isInteger(value.page) && Number.isInteger(value.page_size)
    && Number.isInteger(value.total)
}

export async function getAdminOverview(): Promise<AdminOverview> {
  const payload = await adminJson<unknown>(API_ENDPOINTS.admin.overview, 'The admin overview response was invalid.')
  if (!isRecord(payload) || !isNumber(payload.total_athletes) || !isNumber(payload.total_assessments)
      || !Array.isArray(payload.assessment_breakdown) || !Array.isArray(payload.recent_assessments)
      || !Array.isArray(payload.recently_registered_athletes) || !isRecord(payload.system_status)) {
    throw new AssessmentApiError('The admin overview response did not match the expected API schema.')
  }
  return payload as unknown as AdminOverview
}

export async function getAdminAthletes(options: {
  page?: number; pageSize?: number; search?: string; sport?: string; profileStatus?: 'complete' | 'incomplete'
} = {}): Promise<AdminPage<AdminAthlete>> {
  const url = adminUrl(API_ENDPOINTS.admin.athletes, {
    page: options.page ?? 1, page_size: options.pageSize ?? 25,
    search: options.search, sport: options.sport, profile_status: options.profileStatus,
  })
  const payload = await adminJson<unknown>(url, 'The athlete directory response was invalid.')
  if (!isPage<AdminAthlete>(payload) || !payload.items.every((item) => isRecord(item) && typeof item.athlete_id === 'string')) {
    throw new AssessmentApiError('The athlete directory response did not match the expected API schema.')
  }
  return payload
}

export async function getAdminAthlete(athleteId: string): Promise<AdminAthleteDetail> {
  const payload = await adminJson<unknown>(`${API_ENDPOINTS.admin.athletes}/${encodeURIComponent(athleteId)}`, 'The athlete detail response was invalid.')
  if (!isRecord(payload) || !isRecord(payload.athlete) || typeof payload.athlete.athlete_id !== 'string'
      || (payload.profile !== null && !isRecord(payload.profile))) {
    throw new AssessmentApiError('The athlete detail response did not match the expected API schema.')
  }
  return payload as unknown as AdminAthleteDetail
}

export async function getAdminAssessments(options: {
  page?: number; pageSize?: number; exerciseType?: string; search?: string; athleteId?: string; sort?: 'newest' | 'oldest'
} = {}): Promise<AdminPage<AdminAssessmentItem>> {
  const url = adminUrl(API_ENDPOINTS.admin.assessments, {
    page: options.page ?? 1, page_size: options.pageSize ?? 25,
    exercise_type: options.exerciseType, search: options.search,
    athlete_id: options.athleteId, sort: options.sort ?? 'newest',
  })
  const payload = await adminJson<unknown>(url, 'The assessment directory response was invalid.')
  if (!isPage<AdminAssessmentItem>(payload) || !payload.items.every((item) => isRecord(item) && typeof item.assessment_id === 'string')) {
    throw new AssessmentApiError('The assessment directory response did not match the expected API schema.')
  }
  return payload
}

export async function getAdminAssessment(assessmentId: string): Promise<AdminAssessmentDetail> {
  const payload = await adminJson<unknown>(`${API_ENDPOINTS.admin.assessments}/${encodeURIComponent(assessmentId)}`, 'The assessment detail response was invalid.')
  if (!isRecord(payload) || typeof payload.assessment_id !== 'string' || typeof payload.exercise_type !== 'string'
      || typeof payload.submitted_at !== 'string' || !isAssessmentResponse(payload.response)) {
    throw new AssessmentApiError('The assessment detail response did not match the expected API schema.')
  }
  return payload as unknown as AdminAssessmentDetail
}
