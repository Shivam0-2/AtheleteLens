import { useEffect, useState, type FormEvent } from 'react'
import { Activity, ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError, getAthleteProfileCompletion, requestOTP, verifyOTP, type OTPPurpose } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { athleteProfilePath, workspacePath } from '../auth/paths'
import { PublicLayout } from '../components/layout/PublicLayout'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'

const RESEND_COOLDOWN_SECONDS = (() => {
  const configured = Number(import.meta.env.VITE_OTP_RESEND_COOLDOWN_SECONDS)
  return Number.isFinite(configured) && configured > 0 ? Math.floor(configured) : 60
})()

export function AuthPage({ mode = 'login', admin = false }: { mode?: 'login' | 'register'; admin?: boolean }) {
  const purpose: OTPPurpose = mode === 'register' ? 'registration' : 'login'
  const { status, user, error: sessionError, refreshSession } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [challengeId, setChallengeId] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [resendAt, setResendAt] = useState<number | null>(null)
  const [clock, setClock] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [finishingVerification, setFinishingVerification] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const secondsRemaining = resendAt ? Math.max(0, Math.ceil((resendAt - clock) / 1000)) : 0

  useEffect(() => {
    if (status === 'authenticated' && user && !finishingVerification) navigate(workspacePath(user.role), { replace: true })
  }, [status, user, finishingVerification, navigate])

  useEffect(() => {
    if (!resendAt || secondsRemaining === 0) return
    const timer = window.setInterval(() => setClock(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [resendAt, secondsRemaining])

  async function sendCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (busy || (challengeId && secondsRemaining > 0)) return
    setBusy(true)
    setError(null)
    try {
      const challenge = await requestOTP(email.trim(), purpose)
      setChallengeId(challenge.challenge_id)
      setCode('')
      const nextResendAt = Date.now() + RESEND_COOLDOWN_SECONDS * 1000
      setResendAt(nextResendAt)
      setClock(Date.now())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not request a verification code. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!challengeId || code.length !== 6 || busy) return
    setBusy(true)
    setFinishingVerification(true)
    setError(null)
    try {
      await verifyOTP({ challenge_id: challengeId, email: email.trim(), purpose, code })
      const current = await refreshSession()
      if (!current) throw new ApiError('The session could not be restored after verification. Request a new code and try again.')

      const requested = (location.state as { from?: string } | null)?.from
      if (current.role === 'admin') {
        navigate(requested?.startsWith('/admin') ? requested : workspacePath(current.role), { replace: true })
        return
      }
      let profileComplete = false
      try {
        profileComplete = (await getAthleteProfileCompletion()).is_complete
      } catch {
        // The protected athlete route repeats this check and provides retry UI if needed.
        navigate('/dashboard', { replace: true })
        return
      }
      const safeDestination = profileComplete
        ? requested?.startsWith('/dashboard') || requested?.startsWith('/exercises') || requested?.startsWith('/assessments') || requested?.startsWith('/results') || requested === '/profile'
          ? requested : athleteProfilePath(profileComplete)
        : athleteProfilePath(profileComplete)
      navigate(safeDestination, { replace: true })
    } catch (cause) {
      setCode('')
      setError(cause instanceof Error ? cause.message : 'The code could not be verified. Request a new code and try again.')
    } finally {
      setBusy(false)
    }
  }

  function editEmail() {
    setChallengeId(null)
    setCode('')
    setResendAt(null)
    setError(null)
  }

  const title = mode === 'register' ? 'Create your account' : admin ? 'Administrator sign-in' : 'Athlete sign-in'
  const submitLabel = mode === 'register' ? 'Create account' : admin ? 'Administrator sign-in' : 'Continue with email'

  return <PublicLayout><div className="auth-page"><div className="auth-decoration"><div className="auth-mark"><Activity size={28} /></div><div className="auth-quote"><span className="eyebrow">ATHLETELENS · PERFORMANCE LAB</span><h2>Movement,<br /><em>with context.</em></h2><p>Review preliminary video-based assessments with the measurements and limitations kept in view.</p></div><span className="auth-footnote">EMAIL VERIFICATION · PRIVATE SESSION</span></div><main className="auth-main"><section className="auth-card">
    <div className="auth-title"><span className="eyebrow">{admin ? 'ADMINISTRATOR WORKSPACE' : mode === 'register' ? 'ATHLETE REGISTRATION' : 'ATHLETE WORKSPACE'}</span><h1>{title}</h1><p>{challengeId ? `Enter the six-digit code sent to ${email}.` : mode === 'register' ? 'Start with your email. Athlete profile details are collected during onboarding.' : 'Sign in securely with a one-time code sent to your email.'}</p></div>
    {sessionError && status === 'unavailable' && <div className="form-error" role="alert">Could not verify an existing session: {sessionError}</div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    {!challengeId ? <form className="auth-form" onSubmit={sendCode}>
      <label htmlFor="auth-email">Email address</label>
      <Input id="auth-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={320} placeholder="you@example.com" disabled={busy} />
      <Button className="auth-submit" type="submit" disabled={busy || !email.trim()}>{busy ? <><LoaderCircle size={16} className="spin-icon" /> Requesting code…</> : <>{submitLabel} <ArrowRight size={16} /></>}</Button>
    </form> : <form className="auth-form" onSubmit={verifyCode}>
      <label htmlFor="auth-otp">Verification code</label>
      <Input id="auth-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required aria-describedby="otp-help" disabled={busy} />
      <p id="otp-help" className="otp-help">The code expires after a short period and can only be used once.</p>
      <Button className="auth-submit" type="submit" disabled={busy || code.length !== 6}>{busy ? <><LoaderCircle size={16} className="spin-icon" /> Verifying…</> : <><CheckCircle2 size={16} /> Verify and continue</>}</Button>
      <div className="otp-actions"><button type="button" className="text-button" onClick={editEmail} disabled={busy}><ArrowLeft size={14} /> Change email</button><button type="button" className="text-button" onClick={() => void sendCode()} disabled={busy || secondsRemaining > 0}>{secondsRemaining > 0 ? `Resend in ${secondsRemaining}s` : 'Resend code'}</button></div>
    </form>}
    <div className="auth-switch">{admin ? <>Athlete access? <Link to="/login">Sign in as athlete</Link></> : mode === 'register' ? <>Already registered? <Link to="/login">Sign in</Link></> : <>New to AthleteLens? <Link to="/register">Create an athlete account</Link></>}</div>
    {!admin && <div className="auth-switch auth-admin-link"><Link to="/admin/login">Administrator access</Link></div>}
    <div className="auth-security-note">Administrator access is assigned by the backend. Public registration creates athlete accounts only.</div>
  </section></main></div></PublicLayout>
}
