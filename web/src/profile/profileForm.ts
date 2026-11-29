import type { AthleteProfile, AthleteProfileCompletion, AthleteProfileUpdate } from '../types'

export interface ProfileFormValues {
  full_name: string
  date_of_birth: string
  gender: string
  height_cm: string
  weight_kg: string
  dominant_hand: string
  fitness_experience_level: string
  primary_sport: string
  secondary_sport: string
  playing_position: string
  years_of_experience: string
  training_frequency: string
  fitness_goals: string[]
  profile_photo_url: string
}

export const PROFILE_STEPS = [
  { id: 'personal', title: 'Personal information', fields: ['full_name', 'date_of_birth', 'gender'] },
  { id: 'physical', title: 'Physical information', fields: ['height_cm', 'weight_kg', 'dominant_hand', 'fitness_experience_level'] },
  { id: 'sports', title: 'Sports background', fields: ['primary_sport', 'secondary_sport', 'playing_position', 'years_of_experience', 'training_frequency'] },
  { id: 'goals', title: 'Fitness goals', fields: ['fitness_goals', 'profile_photo_url'] },
] as const

export function emptyProfileForm(): ProfileFormValues {
  return {
    full_name: '', date_of_birth: '', gender: '', height_cm: '', weight_kg: '',
    dominant_hand: '', fitness_experience_level: '', primary_sport: '', secondary_sport: '',
    playing_position: '', years_of_experience: '', training_frequency: '',
    fitness_goals: [], profile_photo_url: '',
  }
}

export function profileToForm(profile: AthleteProfile | null, email: string): ProfileFormValues {
  if (!profile) return emptyProfileForm()
  return {
    full_name: profile.full_name.trim().toLowerCase() === email.trim().toLowerCase() ? '' : profile.full_name,
    date_of_birth: profile.date_of_birth ?? '', gender: profile.gender ?? '',
    height_cm: profile.height_cm === null ? '' : String(profile.height_cm),
    weight_kg: profile.weight_kg === null ? '' : String(profile.weight_kg),
    dominant_hand: profile.dominant_hand ?? '', fitness_experience_level: profile.fitness_experience_level ?? '',
    primary_sport: profile.primary_sport ?? '', secondary_sport: profile.secondary_sport ?? '',
    playing_position: profile.playing_position ?? '', years_of_experience: profile.years_of_experience === null ? '' : String(profile.years_of_experience),
    training_frequency: profile.training_frequency ?? '', fitness_goals: profile.fitness_goals ?? [],
    profile_photo_url: profile.profile_photo_url ?? '',
  }
}

function boundedNumber(value: string, minimum: number, maximum: number, label: string, integer = false): string | null {
  if (!value.trim()) return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < minimum || number > maximum || (integer && !Number.isInteger(number))) {
    return `${label} must be ${integer ? 'a whole number ' : ''}between ${minimum} and ${maximum}.`
  }
  return null
}

export function validateProfileStep(values: ProfileFormValues, email: string, step?: number): Record<string, string> {
  const errors: Record<string, string> = {}
  const include = (index: number) => step === undefined || step === index
  if (include(0)) {
    if (!values.full_name.trim()) errors.full_name = 'Enter your full name to continue.'
    else if (values.full_name.trim().length > 200) errors.full_name = 'Name must be 200 characters or fewer.'
    else if (values.full_name.trim().toLowerCase() === email.trim().toLowerCase()) errors.full_name = 'Enter your name; your email address is not a profile name.'
    if (values.date_of_birth && (Number.isNaN(Date.parse(values.date_of_birth)) || values.date_of_birth > new Date().toISOString().slice(0, 10))) {
      errors.date_of_birth = 'Date of birth must be a valid date that is not in the future.'
    }
    if (values.gender.length > 40) errors.gender = 'Gender must be 40 characters or fewer.'
  }
  if (include(1)) {
    const heightError = boundedNumber(values.height_cm, 50, 250, 'Height')
    const weightError = boundedNumber(values.weight_kg, 20, 300, 'Weight')
    const experienceError = boundedNumber(values.years_of_experience, 0, 100, 'Years of experience', true)
    if (heightError) errors.height_cm = heightError
    if (weightError) errors.weight_kg = weightError
    if (experienceError) errors.years_of_experience = experienceError
    if (values.dominant_hand.length > 40) errors.dominant_hand = 'Dominant hand must be 40 characters or fewer.'
    if (values.fitness_experience_level.length > 80) errors.fitness_experience_level = 'Fitness experience must be 80 characters or fewer.'
  }
  if (include(2)) {
    if (values.primary_sport.length > 120) errors.primary_sport = 'Primary sport must be 120 characters or fewer.'
    if (values.secondary_sport.length > 120) errors.secondary_sport = 'Secondary sport must be 120 characters or fewer.'
    if (values.playing_position.length > 120) errors.playing_position = 'Playing position must be 120 characters or fewer.'
    if (values.training_frequency.length > 100) errors.training_frequency = 'Training frequency must be 100 characters or fewer.'
  }
  if (include(3)) {
    if (values.fitness_goals.length > 20) errors.fitness_goals = 'You can add up to 20 goals.'
    else if (values.fitness_goals.some((goal) => !goal.trim() || goal.trim().length > 200)) errors.fitness_goals = 'Each goal must contain 1 to 200 characters.'
    if (values.profile_photo_url.trim()) {
      try {
        const url = new URL(values.profile_photo_url.trim())
        if (url.protocol !== 'http:' && url.protocol !== 'https:') errors.profile_photo_url = 'Use an HTTP or HTTPS photo URL.'
      } catch { errors.profile_photo_url = 'Enter a valid HTTP or HTTPS URL.' }
    }
  }
  return errors
}

export function profileToPayload(values: ProfileFormValues): AthleteProfileUpdate {
  return {
    full_name: values.full_name.trim(),
    date_of_birth: values.date_of_birth || null,
    gender: values.gender.trim() || null,
    height_cm: values.height_cm.trim() ? Number(values.height_cm) : null,
    weight_kg: values.weight_kg.trim() ? Number(values.weight_kg) : null,
    dominant_hand: values.dominant_hand.trim() || null,
    fitness_experience_level: values.fitness_experience_level.trim() || null,
    primary_sport: values.primary_sport.trim() || null,
    secondary_sport: values.secondary_sport.trim() || null,
    playing_position: values.playing_position.trim() || null,
    years_of_experience: values.years_of_experience.trim() ? Number(values.years_of_experience) : null,
    training_frequency: values.training_frequency.trim() || null,
    fitness_goals: values.fitness_goals.map((goal) => goal.trim()).filter(Boolean),
    profile_photo_url: values.profile_photo_url.trim() || null,
  }
}

export function completionLabel(completion: AthleteProfileCompletion | null): string {
  return completion ? `${completion.completion_percentage}% complete` : 'Completion unavailable'
}
