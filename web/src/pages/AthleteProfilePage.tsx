import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { ApiError, getAthleteProfile, getAthleteProfileCompletion, updateAthleteProfile } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PublicLayout } from '../components/layout/PublicLayout'
import { PageHeading } from '../components/layout/PageContainer'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { LoadingState } from '../components/ui/States'
import type { AthleteProfile, AthleteProfileCompletion } from '../types'
import { emptyProfileForm, profileToForm, profileToPayload, PROFILE_STEPS, validateProfileStep, type ProfileFormValues } from '../profile/profileForm'

type FieldName = keyof ProfileFormValues

function ProfileField({ id, label, value, onChange, type = 'text', maxLength, min, max, step, error, help }: {
  id: FieldName; label: string; value: string; onChange: (event: ChangeEvent<HTMLInputElement>) => void
  type?: string; maxLength?: number; min?: number | string; max?: number | string; step?: string; error?: string; help?: string
}) {
  return <label className="profile-field" htmlFor={`profile-${id}`}>
    <span>{label}</span>
    <Input id={`profile-${id}`} name={id} type={type} value={value} onChange={onChange} maxLength={maxLength} min={min} max={max} step={step} aria-invalid={Boolean(error)} aria-describedby={error ? `profile-${id}-error` : help ? `profile-${id}-help` : undefined} />
    {help && <small id={`profile-${id}-help`}>{help}</small>}
    {error && <small id={`profile-${id}-error`} className="profile-field-error">{error}</small>}
  </label>
}

function CompletionMeter({ completion }: { completion: AthleteProfileCompletion | null }) {
  if (!completion) return null
  return <section className="profile-completion" aria-label="Profile completion">
    <div><strong>Profile completion</strong><span>{completion.completion_percentage}%</span></div>
    <div className="profile-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completion.completion_percentage} aria-label="Profile completion percentage"><span style={{ width: `${completion.completion_percentage}%` }} /></div>
    {completion.missing_required_fields.length > 0 && <small>Required: {completion.missing_required_fields.join(', ')}</small>}
    {completion.missing_recommended_fields.length > 0 && <small>Recommended details missing: {completion.missing_recommended_fields.map((field) => field.replaceAll('_', ' ')).join(', ')}</small>}
  </section>
}

export function AthleteProfilePage({ onboarding = false }: { onboarding?: boolean }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState<ProfileFormValues>(emptyProfileForm)
  const [completion, setCompletion] = useState<AthleteProfileCompletion | null>(null)
  const [step, setStep] = useState(0)
  const [goalDraft, setGoalDraft] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pageError, setPageError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setPageError(null)
      try {
        const profilePromise = getAthleteProfile().catch((cause: unknown) => {
          if (cause instanceof ApiError && cause.status === 404) return null
          throw cause
        })
        const [profile, currentCompletion] = await Promise.all([profilePromise, getAthleteProfileCompletion()])
        if (!active) return
        setForm(profileToForm(profile, user?.email ?? ''))
        setCompletion(currentCompletion)
      } catch (cause) {
        if (active) setPageError(cause instanceof Error ? cause.message : 'Could not load the athlete profile.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [user?.email])

  const today = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const currentStep = PROFILE_STEPS[step]
  function setValue(field: FieldName, value: string) {
    setForm((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => { const next = { ...previous }; delete next[field]; return next })
    setNotice(null)
  }

  function nextStep() {
    const stepErrors = validateProfileStep(form, user?.email ?? '', step)
    setErrors(stepErrors)
    if (Object.keys(stepErrors).length) return
    setStep((value) => Math.min(PROFILE_STEPS.length - 1, value + 1))
  }

  function previousStep() { setStep((value) => Math.max(0, value - 1)) }

  function addGoal() {
    const value = goalDraft.trim()
    if (!value) return
    const proposed = [...form.fitness_goals, value]
    const goalErrors = validateProfileStep({ ...form, fitness_goals: proposed }, user?.email ?? '', 3)
    if (goalErrors.fitness_goals) { setErrors((previous) => ({ ...previous, fitness_goals: goalErrors.fitness_goals })); return }
    setForm((previous) => ({ ...previous, fitness_goals: proposed }))
    setGoalDraft('')
    setErrors((previous) => { const next = { ...previous }; delete next.fitness_goals; return next })
  }

  async function saveProfile(event?: FormEvent<HTMLFormElement>, finishLater = false) {
    event?.preventDefault()
    if (saving) return
    const validation = validateProfileStep(form, user?.email ?? '')
    setErrors(validation)
    if (Object.keys(validation).length) {
      const firstInvalidStep = PROFILE_STEPS.findIndex((item) => item.fields.some((field) => validation[field]))
      if (firstInvalidStep >= 0) setStep(firstInvalidStep)
      return
    }
    setSaving(true)
    setPageError(null)
    setNotice(null)
    try {
      const saved: AthleteProfile = await updateAthleteProfile(profileToPayload(form))
      const updatedCompletion = await getAthleteProfileCompletion()
      setForm(profileToForm(saved, user?.email ?? ''))
      setCompletion(updatedCompletion)
      if (onboarding) {
        if (updatedCompletion.is_complete) navigate('/dashboard', { replace: true })
        else setPageError('A profile name is required before you can continue to your workspace.')
      } else {
        setNotice(finishLater ? 'Your profile has been saved. You can complete the remaining details later.' : 'Your profile changes have been saved.')
      }
    } catch (cause) {
      setPageError(cause instanceof Error ? cause.message : 'Could not save your profile. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const formContent = <>
    {loading ? <LoadingState label="Loading your profile…" /> : <>
      {pageError && <div className="form-error profile-form-message" role="alert">{pageError}</div>}
      {notice && <div className="profile-success-message" role="status"><CheckCircle2 size={16} />{notice}</div>}
      <CompletionMeter completion={completion} />
      <div className="profile-stepper" aria-label="Profile steps">
        {PROFILE_STEPS.map((item, index) => <button key={item.id} type="button" className={index === step ? 'profile-step profile-step-active' : index < step ? 'profile-step profile-step-done' : 'profile-step'} aria-current={index === step ? 'step' : undefined} disabled={index > step} onClick={() => setStep(index)}><span>{index < step ? <CheckCircle2 size={16} /> : index + 1}</span><strong>{item.title}</strong></button>)}
      </div>
      <div className="profile-step-progress"><span style={{ width: `${((step + 1) / PROFILE_STEPS.length) * 100}%` }} /></div>
      <form className="profile-form" noValidate onSubmit={(event) => step < PROFILE_STEPS.length - 1 ? (event.preventDefault(), nextStep()) : void saveProfile(event)}>
        <div className="profile-step-heading"><span>STEP {step + 1} OF {PROFILE_STEPS.length}</span><h2>{currentStep.title}</h2><p>{step === 0 ? 'Start with the details needed to identify your athlete profile.' : 'Optional information can be left blank and updated later.'}</p></div>

        {step === 0 && <div className="profile-fields-grid">
          <ProfileField id="full_name" label="Full name *" value={form.full_name} onChange={(event) => setValue('full_name', event.target.value)} maxLength={200} error={errors.full_name} />
          <ProfileField id="date_of_birth" label="Date of birth" value={form.date_of_birth} onChange={(event) => setValue('date_of_birth', event.target.value)} type="date" max={today} error={errors.date_of_birth} />
          <ProfileField id="gender" label="Gender" value={form.gender} onChange={(event) => setValue('gender', event.target.value)} maxLength={40} error={errors.gender} help="Optional; enter a description you are comfortable sharing." />
        </div>}

        {step === 1 && <div className="profile-fields-grid">
          <ProfileField id="height_cm" label="Height (cm)" value={form.height_cm} onChange={(event) => setValue('height_cm', event.target.value)} type="number" min={50} max={250} step="0.1" error={errors.height_cm} />
          <ProfileField id="weight_kg" label="Weight (kg)" value={form.weight_kg} onChange={(event) => setValue('weight_kg', event.target.value)} type="number" min={20} max={300} step="0.1" error={errors.weight_kg} />
          <ProfileField id="dominant_hand" label="Dominant hand" value={form.dominant_hand} onChange={(event) => setValue('dominant_hand', event.target.value)} maxLength={40} error={errors.dominant_hand} />
          <ProfileField id="fitness_experience_level" label="Fitness experience level" value={form.fitness_experience_level} onChange={(event) => setValue('fitness_experience_level', event.target.value)} maxLength={80} error={errors.fitness_experience_level} />
        </div>}

        {step === 2 && <div className="profile-fields-grid">
          <ProfileField id="primary_sport" label="Primary sport" value={form.primary_sport} onChange={(event) => setValue('primary_sport', event.target.value)} maxLength={120} error={errors.primary_sport} />
          <ProfileField id="secondary_sport" label="Secondary sport" value={form.secondary_sport} onChange={(event) => setValue('secondary_sport', event.target.value)} maxLength={120} error={errors.secondary_sport} />
          <ProfileField id="playing_position" label="Playing position" value={form.playing_position} onChange={(event) => setValue('playing_position', event.target.value)} maxLength={120} error={errors.playing_position} />
          <ProfileField id="years_of_experience" label="Years of experience" value={form.years_of_experience} onChange={(event) => setValue('years_of_experience', event.target.value)} type="number" min={0} max={100} step="1" error={errors.years_of_experience} />
          <ProfileField id="training_frequency" label="Training frequency" value={form.training_frequency} onChange={(event) => setValue('training_frequency', event.target.value)} maxLength={100} error={errors.training_frequency} help="For example, sessions per week." />
        </div>}

        {step === 3 && <div className="profile-fields-grid profile-goals-fields">
          <div className="profile-field profile-goals-field"><span>Fitness goals</span><div className="profile-goal-entry"><Input aria-label="Add a fitness goal" value={goalDraft} maxLength={200} onChange={(event) => setGoalDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addGoal() } }} placeholder="Add a goal" /><Button type="button" variant="secondary" onClick={addGoal} disabled={!goalDraft.trim() || form.fitness_goals.length >= 20}>Add goal</Button></div>
            {form.fitness_goals.length > 0 && <ul className="profile-goal-list">{form.fitness_goals.map((goal, index) => <li key={`${goal}-${index}`}><span>{goal}</span><button type="button" aria-label={`Remove goal ${goal}`} onClick={() => setForm((previous) => ({ ...previous, fitness_goals: previous.fitness_goals.filter((_, goalIndex) => goalIndex !== index) }))}>Remove</button></li>)}</ul>}
            {errors.fitness_goals && <small className="profile-field-error" role="alert">{errors.fitness_goals}</small>}
            <small>Add up to 20 optional goals. These are stored as profile text, not interpreted as performance targets.</small>
          </div>
          <ProfileField id="profile_photo_url" label="Profile photo URL (optional)" value={form.profile_photo_url} onChange={(event) => setValue('profile_photo_url', event.target.value)} type="url" error={errors.profile_photo_url} help="The current profile API stores a URL only; file upload is not available." />
        </div>}

        <div className="profile-form-actions">
          {step > 0 ? <Button type="button" variant="secondary" onClick={previousStep} disabled={saving}><ArrowLeft size={15} /> Back</Button> : <span />}
          {step < PROFILE_STEPS.length - 1 ? <Button type="submit" disabled={saving}>Continue <ArrowRight size={15} /></Button> : <Button type="submit" disabled={saving}>{saving ? <><LoaderCircle size={16} className="spin-icon" /> Saving…</> : <><CheckCircle2 size={16} /> Save profile</>}</Button>}
        </div>
        {onboarding && <div className="profile-later-action"><Button type="button" variant="ghost" onClick={() => void saveProfile(undefined, true)} disabled={saving}>Save with current details and finish later</Button><small>Full name is required to enter the athlete workspace. Other profile details can be added from Profile later.</small></div>}
      </form>
    </>}
  </>

  if (onboarding) return <PublicLayout><section className="profile-onboarding-page"><header className="profile-onboarding-intro"><span className="page-eyebrow">ATHLETE PROFILE</span><h1>Set up your profile</h1><p>Provide a name to continue. The remaining details are optional and can be completed later.</p></header><Card className="profile-flow-card">{formContent}</Card></section></PublicLayout>

  return <div className="page-stack profile-edit-page">
    <PageHeading eyebrow="ATHLETE WORKSPACE" title="Your profile" description="Review your saved information and update it when needed." actions={<Badge tone={completion?.is_complete ? 'success' : 'warning'}>{completion?.is_complete ? 'Required profile complete' : 'Profile incomplete'}</Badge>} />
    <Card className="profile-flow-card">{formContent}</Card>
    {!loading && <div className="profile-edit-footer"><Link to="/dashboard">Return to overview</Link></div>}
  </div>
}
