import type { AssessmentResponse } from '../types'

export interface StoredAssessment {
  id: string
  savedAt: string
  ownerId: string | null
  response: AssessmentResponse
}

export const ASSESSMENT_STORAGE_KEY = 'athletelens.assessments.v1'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseStoredAssessment(value: unknown): StoredAssessment | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.savedAt !== 'string' || !isRecord(value.response)) return null
  if (typeof value.response.exercise_type !== 'string'
      || typeof value.response.processing_status !== 'string'
      || typeof value.response.input_filename !== 'string') return null
  return {
    id: value.id,
    savedAt: value.savedAt,
    ownerId: typeof value.ownerId === 'string' ? value.ownerId : null,
    response: value.response as unknown as AssessmentResponse,
  }
}

function createId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function readAssessments(): StoredAssessment[] {
  try {
    const raw = localStorage.getItem(ASSESSMENT_STORAGE_KEY)
    if (!raw) return []
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.map(parseStoredAssessment).filter((item): item is StoredAssessment => item !== null)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  } catch {
    return []
  }
}

export function getAssessment(id: string): StoredAssessment | null {
  return readAssessments().find((assessment) => assessment.id === id) ?? null
}

/** Store only the real API response and lightweight local metadata, never the video itself. */
export function saveAssessment(response: AssessmentResponse, ownerId: string): StoredAssessment | null {
  try {
    const assessment: StoredAssessment = {
      id: createId(),
      savedAt: new Date().toISOString(),
      ownerId,
      response,
    }
    localStorage.setItem(ASSESSMENT_STORAGE_KEY, JSON.stringify([assessment, ...readAssessments()]))
    return assessment
  } catch {
    return null
  }
}
