import { describe, expect, it } from 'vitest'
import { emptyProfileForm, profileToPayload, profileToForm, validateProfileStep } from './profileForm'

describe('athlete profile onboarding form', () => {
  it('requires a real name distinct from the registration email', () => {
    expect(validateProfileStep(emptyProfileForm(), 'athlete@example.test', 0).full_name).toBeTruthy()
    expect(validateProfileStep({ ...emptyProfileForm(), full_name: 'athlete@example.test' }, 'athlete@example.test', 0).full_name).toContain('email address')
  })

  it('allows optional fields to remain blank and serializes them as null', () => {
    const form = { ...emptyProfileForm(), full_name: 'Avery Athlete' }
    expect(validateProfileStep(form, 'athlete@example.test')).toEqual({})
    const payload = profileToPayload(form)
    expect(payload.full_name).toBe('Avery Athlete')
    expect(payload.height_cm).toBeNull()
    expect(payload.primary_sport).toBeNull()
    expect(payload.fitness_goals).toEqual([])
    expect(payload.profile_photo_url).toBeNull()
  })

  it('validates physical limits, date, goal count, and supported photo URL', () => {
    const form = {
      ...emptyProfileForm(), full_name: 'Avery', date_of_birth: '2999-01-01',
      height_cm: '251', weight_kg: '19', years_of_experience: '2.5',
      fitness_goals: Array.from({ length: 21 }, (_, index) => `Goal ${index}`), profile_photo_url: 'javascript:alert(1)',
    }
    const errors = validateProfileStep(form, 'a@example.test')
    expect(errors.date_of_birth).toBeTruthy()
    expect(errors.height_cm).toBeTruthy()
    expect(errors.weight_kg).toBeTruthy()
    expect(errors.years_of_experience).toBeTruthy()
    expect(errors.fitness_goals).toBeTruthy()
    expect(errors.profile_photo_url).toBeTruthy()
  })

  it('maps saved profile values back into editable fields', () => {
    const form = profileToForm({
      full_name: 'Avery Athlete', date_of_birth: null, gender: null, height_cm: '175.50', weight_kg: null,
      dominant_hand: null, fitness_experience_level: null, primary_sport: 'Football', secondary_sport: null,
      playing_position: null, years_of_experience: 4, training_frequency: null, fitness_goals: ['Strength'],
      profile_photo_url: null, created_at: '', updated_at: '',
    }, 'athlete@example.test')
    expect(form.height_cm).toBe('175.50')
    expect(form.primary_sport).toBe('Football')
    expect(form.fitness_goals).toEqual(['Strength'])
  })
})
