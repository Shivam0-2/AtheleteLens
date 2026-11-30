export type ExerciseKey = 'pushups' | 'curlups' | 'vertical-jumps' | 'broad-jumps'

export interface ExerciseInfo {
  key: ExerciseKey
  name: string
  shortName: string
  description: string
  focus: string
  icon: string
  endpoint: string
}

export interface BaseAssessmentResponse {
  status?: string
  processing_status: string
  assessment_notice?: string
  input_filename: string
  exercise_type: string
  video: { fps: number; width: number; height: number }
  total_frames_processed: number
  frames_with_detected_poses: number
  frames_with_valid_measurements?: number
  frames_with_valid_elbow_angle?: number
  pose_detection_percentage: number
  measurement_coverage_percentage?: number
  measurement_quality?: Record<string, unknown>
  detected_repetitions?: number
  average_elbow_angle_degrees?: number | null
  minimum_elbow_angle_degrees?: number | null
  maximum_elbow_angle_degrees?: number | null
  accepted_repetition_timestamps?: Array<Record<string, unknown>>
  rejected_events?: Array<Record<string, unknown>>
  accepted_attempt_count?: number
  accepted_attempts?: Array<Record<string, unknown>>
  rejected_attempt_count?: number
  rejected_attempts?: Array<Record<string, unknown>>
  measurement_summary?: Record<string, unknown>
  physical_distance_attempt_count?: number | null
  physical_distance_available?: boolean | null
  detector_configuration?: Record<string, unknown>
  annotated_video_available?: boolean
  annotated_video_url?: string | null
  annotated_video_path?: string | null
  warnings?: string[]
}

export interface PushUpAssessmentResponse extends BaseAssessmentResponse {
  exercise_type: 'push_up'
  detected_repetitions: number
  frames_with_valid_elbow_angle: number
  average_elbow_angle_degrees: number | null
  minimum_elbow_angle_degrees: number | null
  maximum_elbow_angle_degrees: number | null
  accepted_repetition_timestamps: Array<Record<string, unknown>>
  rejected_events: Array<Record<string, unknown>>
}

export interface ProtocolAssessmentResponse extends BaseAssessmentResponse {
  exercise_type: 'curl_up' | 'vertical_jump' | 'standing_broad_jump'
  frames_with_valid_measurements: number
  measurement_coverage_percentage: number
  measurement_quality: Record<string, unknown>
  accepted_attempt_count: number
  accepted_attempts: Array<Record<string, unknown>>
  rejected_attempt_count: number
  rejected_attempts: Array<Record<string, unknown>>
  measurement_summary: Record<string, unknown>
  physical_distance_attempt_count: number | null
  physical_distance_available: boolean | null
  detector_configuration: Record<string, unknown>
  annotated_video_available: boolean
  annotated_video_path: string | null
}

export type AssessmentResponse = PushUpAssessmentResponse | ProtocolAssessmentResponse

export interface AthleteProfile {
  full_name: string
  date_of_birth: string | null
  gender: string | null
  height_cm: string | number | null
  weight_kg: string | number | null
  dominant_hand: string | null
  fitness_experience_level: string | null
  primary_sport: string | null
  secondary_sport: string | null
  playing_position: string | null
  years_of_experience: number | null
  training_frequency: string | null
  fitness_goals: string[] | null
  profile_photo_url: string | null
  created_at: string
  updated_at: string
}

export interface AthleteProfileUpdate {
  full_name: string
  date_of_birth: string | null
  gender: string | null
  height_cm: number | null
  weight_kg: number | null
  dominant_hand: string | null
  fitness_experience_level: string | null
  primary_sport: string | null
  secondary_sport: string | null
  playing_position: string | null
  years_of_experience: number | null
  training_frequency: string | null
  fitness_goals: string[] | null
  profile_photo_url: string | null
}

export interface AthleteProfileCompletion {
  completion_percentage: number
  completed_fields: string[]
  missing_required_fields: string[]
  missing_recommended_fields: string[]
  is_complete: boolean
}

export interface AssessmentRecord {
  assessment_id: string
  athlete_id: string
  exercise_type: string
  submitted_at: string
  response: AssessmentResponse
  configuration: Record<string, unknown>
  algorithm_version: string | null
  annotated_video_id: string | null
  annotated_video_url: string | null
}

export interface CoachMessage {
  message_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

export interface CoachConversationSummary {
  conversation_id: string
  title: string
  assessment_id: string | null
  created_at: string
  updated_at: string
  message_count: number
}

export interface CoachConversation extends CoachConversationSummary {
  messages: CoachMessage[]
}

export interface CoachMessageSubmission {
  user_message: CoachMessage
  assistant_message: CoachMessage
}

export interface AdminAthlete {
  athlete_id: string
  email: string
  full_name: string | null
  registered_at: string
  is_active: boolean
  profile_completion_status: 'complete' | 'incomplete'
  profile_completion_percentage: number
  primary_sport: string | null
  assessment_count: number
}

export interface AdminAssessmentItem {
  assessment_id: string
  athlete_id: string | null
  athlete_email: string | null
  athlete_name: string | null
  exercise_type: string
  submitted_at: string
  processing_status: string | null
  accepted_count: number | null
  rejected_count: number | null
  pose_detection_percentage: number | null
  measurement_coverage_percentage: number | null
  warnings: string[]
  calibration: Record<string, unknown> | null
  annotated_video_url: string | null
}

export interface AdminPage<T> {
  items: T[]
  page: number
  page_size: number
  total: number
}

export interface AdminOverview {
  total_athletes: number
  total_assessments: number
  assessment_breakdown: Array<{ exercise_type: string; count: number }>
  recent_assessments: AdminAssessmentItem[]
  recently_registered_athletes: AdminAthlete[]
  system_status: { api: 'available'; database: 'available'; pose_model: 'available' | 'unavailable' }
}

export interface AdminAthleteDetail {
  athlete: AdminAthlete
  profile: Record<string, unknown> | null
}

export interface AdminAssessmentDetail extends Omit<AssessmentRecord, 'athlete_id'> {
  athlete_id: string | null
  athlete_email: string | null
  athlete_name: string | null
  response: AssessmentResponse
}

export interface RequestError {
  message: string
  status?: number
  detail?: unknown
}
