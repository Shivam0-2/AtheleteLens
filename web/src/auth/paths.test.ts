import { describe, expect, it } from 'vitest'
import { loginPath, workspacePath } from './paths'

describe('backend role navigation', () => {
  it('routes athletes and administrators only to their assigned workspace', () => {
    expect(workspacePath('athlete')).toBe('/dashboard')
    expect(workspacePath('admin')).toBe('/admin/diagnostics')
    expect(loginPath('athlete')).toBe('/login')
    expect(loginPath('admin')).toBe('/admin/login')
  })
})
