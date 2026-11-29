import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_ENDPOINTS } from './config'
import { getAthleteProfile, getAthleteProfileCompletion, updateAthleteProfile } from './client'

const profile = {
  full_name: 'Avery Athlete', date_of_birth: null, gender: null, height_cm: '175.50', weight_kg: null,
  dominant_hand: null, fitness_experience_level: null, primary_sport: 'Football', secondary_sport: null,
  playing_position: null, years_of_experience: 4, training_frequency: null, fitness_goals: ['Strength'],
  profile_photo_url: null, created_at: '2026-11-29T00:00:00Z', updated_at: '2026-11-29T00:00:00Z',
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('athlete profile API client', () => {
  it('loads the authenticated profile and completion from backend endpoints', async () => {
    const completion = { completion_percentage: 33.3, completed_fields: ['full_name', 'primary_sport'], missing_required_fields: [], missing_recommended_fields: ['date_of_birth'], is_complete: true }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(profile), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(completion), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(getAthleteProfile()).resolves.toEqual(profile)
    await expect(getAthleteProfileCompletion()).resolves.toEqual(completion)
    expect(fetchMock.mock.calls[0][0]).toBe(API_ENDPOINTS.athleteProfile.profile)
    expect(fetchMock.mock.calls[1][0]).toBe(API_ENDPOINTS.athleteProfile.completion)
    expect(fetchMock.mock.calls.every(([, init]) => init?.credentials === 'include')).toBe(true)
  })

  it('preserves a missing profile as an HTTP 404 for onboarding to handle', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: 'Athlete profile not found.' }), { status: 404 })))
    await expect(getAthleteProfile()).rejects.toMatchObject({ status: 404, message: 'Athlete profile not found.' })
  })

  it('updates only the profile schema through the existing PUT endpoint', async () => {
    const payload = {
      full_name: 'Avery Athlete', date_of_birth: null, gender: null, height_cm: 175.5, weight_kg: null,
      dominant_hand: null, fitness_experience_level: null, primary_sport: null, secondary_sport: null,
      playing_position: null, years_of_experience: null, training_frequency: null,
      fitness_goals: [], profile_photo_url: null,
    }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(profile), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(updateAthleteProfile(payload)).resolves.toEqual(profile)
    expect(fetchMock.mock.calls[0][0]).toBe(API_ENDPOINTS.athleteProfile.profile)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'PUT', credentials: 'include' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual(payload)
  })
})
