import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_ENDPOINTS } from './config'
import { getCurrentUser, logoutSession, requestOTP, verifyOTP } from './client'

const user = {
  id: 'user-123', email: 'athlete@example.test', role: 'athlete' as const,
  is_active: true, email_verified_at: '2026-11-29T00:00:00Z',
  profile_completion_status: 'incomplete' as const,
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('cookie-session authentication API', () => {
  it('requests an email registration OTP through the API proxy', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ challenge_id: 'challenge-1', message: 'If eligible, a code was sent.' }), { status: 202 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(requestOTP('athlete@example.test', 'registration')).resolves.toEqual({
      challenge_id: 'challenge-1', message: 'If eligible, a code was sent.',
    })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(API_ENDPOINTS.auth.otpRequest)
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ email: 'athlete@example.test', purpose: 'registration' })
  })

  it('rejects malformed successful authentication responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ challenge_id: 12 }), { status: 202 })))
    await expect(requestOTP('athlete@example.test', 'login'))
      .rejects.toMatchObject({ message: 'The verification service response did not match the expected API schema.' })
  })

  it.each(['registration', 'login'] as const)('verifies a six-digit %s OTP and accepts the backend-assigned role', async (purpose) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Authenticated.', user }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await verifyOTP({ challenge_id: 'challenge-1', email: user.email, purpose, code: '123456' })
    expect(result.user.role).toBe('athlete')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(API_ENDPOINTS.auth.otpVerify)
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ challenge_id: 'challenge-1', email: user.email, purpose, code: '123456' })
  })

  it.each(['incorrect', 'expired'])('returns the backend verification error for an %s OTP', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: 'The verification code is invalid or expired.' }), { status: 400 })))
    await expect(verifyOTP({ challenge_id: 'challenge-1', email: user.email, purpose: 'login', code: '123456' }))
      .rejects.toMatchObject({ status: 400, message: 'The verification code is invalid or expired.' })
  })

  it('restores a session with a deduplicated cookie-authenticated /me request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(user), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const [first, second] = await Promise.all([getCurrentUser(), getCurrentUser()])
    expect(first).toEqual(user)
    expect(second).toEqual(user)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0][0]).toBe(API_ENDPOINTS.auth.me)
    expect(fetchMock.mock.calls[0][1]?.credentials).toBe('include')
  })

  it('revokes the server session through the logout endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Logged out.' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(logoutSession()).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[0][0]).toBe(API_ENDPOINTS.auth.logout)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'include' })
  })
})
