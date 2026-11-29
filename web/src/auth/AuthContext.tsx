import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, getCurrentUser, logoutSession, type AuthUser } from '../api/client'

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'unavailable'
export const AUTH_EXPIRED_EVENT = 'athletelens:auth-expired'

interface AuthContextValue {
  user: AuthUser | null
  status: AuthStatus
  error: string | null
  refreshSession: () => Promise<AuthUser | null>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [error, setError] = useState<string | null>(null)

  const refreshSession = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const current = await getCurrentUser()
      setUser(current)
      setStatus('authenticated')
      setError(null)
      return current
    } catch (cause) {
      setUser(null)
      if (cause instanceof ApiError && cause.status === 401) {
        setStatus('unauthenticated')
        setError(null)
        return null
      }
      setStatus('unavailable')
      setError(cause instanceof Error ? cause.message : 'Could not verify the current session.')
      throw cause
    }
  }, [])

  const logout = useCallback(async () => {
    await logoutSession()
    setUser(null)
    setStatus('unauthenticated')
    setError(null)
  }, [])

  useEffect(() => {
    let active = true
    try { window.localStorage.removeItem('athletelens.demo-session.v1') } catch { /* No browser identity state is used for authentication. */ }
    const onExpired = () => {
      setUser(null)
      setStatus('unauthenticated')
      setError(null)
    }
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired)
    getCurrentUser().then((current) => {
      if (!active) return
      setUser(current)
      setStatus('authenticated')
    }).catch((cause: unknown) => {
      if (!active) return
      setUser(null)
      if (cause instanceof ApiError && cause.status === 401) {
        setStatus('unauthenticated')
      } else {
        setStatus('unavailable')
        setError(cause instanceof Error ? cause.message : 'Could not verify the current session.')
      }
    })
    return () => {
      active = false
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired)
    }
  }, [])

  const value = useMemo(() => ({ user, status, error, refreshSession, logout }), [user, status, error, refreshSession, logout])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
