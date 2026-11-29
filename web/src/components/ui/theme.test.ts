import { describe, expect, it } from 'vitest'
import { readThemePreference, saveThemePreference, THEME_STORAGE_KEY } from './theme'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    values,
  }
}

describe('theme preference', () => {
  it('uses the system preference when no explicit preference is saved', () => {
    expect(readThemePreference(memoryStorage(), true)).toBe('dark')
    expect(readThemePreference(memoryStorage(), false)).toBe('light')
  })

  it('uses an explicit saved preference and persists only the theme value', () => {
    const storage = memoryStorage()
    saveThemePreference(storage, 'dark')
    expect(storage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect([...storage.values.keys()]).toEqual([THEME_STORAGE_KEY])
    expect(readThemePreference(storage, false)).toBe('dark')
  })
})
