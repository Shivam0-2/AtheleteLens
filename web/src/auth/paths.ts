import type { AuthUser } from '../api/client'

export type AccountRole = AuthUser['role']

export function workspacePath(role: AccountRole): string {
  return role === 'admin' ? '/admin' : '/dashboard'
}

export function loginPath(role: AccountRole): string {
  return role === 'admin' ? '/admin/login' : '/login'
}

export function athleteProfilePath(isComplete: boolean): string {
  return isComplete ? '/dashboard' : '/onboarding/profile'
}
