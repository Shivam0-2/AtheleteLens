import { describe, expect, it } from 'vitest'
import { athleteProfilePath, loginPath, workspacePath } from './paths'

describe('backend role navigation', () => {
  it('routes athletes and administrators only to their assigned workspace', () => {
    expect(workspacePath('athlete')).toBe('/dashboard')
    expect(workspacePath('admin')).toBe('/admin')
    expect(loginPath('athlete')).toBe('/login')
    expect(loginPath('admin')).toBe('/admin/login')
  })

  it('routes athletes according to backend profile completion', () => {
    expect(athleteProfilePath(false)).toBe('/onboarding/profile')
    expect(athleteProfilePath(true)).toBe('/dashboard')
  })
})
