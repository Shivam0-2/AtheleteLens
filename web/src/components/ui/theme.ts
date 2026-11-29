export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'athletelens.theme.v1'

export function readThemePreference(storage: Pick<Storage, 'getItem'>, systemPrefersDark: boolean): Theme {
  const saved = storage.getItem(THEME_STORAGE_KEY)
  if (saved === 'light' || saved === 'dark') return saved
  return systemPrefersDark ? 'dark' : 'light'
}

export function saveThemePreference(storage: Pick<Storage, 'setItem'>, theme: Theme): void {
  storage.setItem(THEME_STORAGE_KEY, theme)
}
