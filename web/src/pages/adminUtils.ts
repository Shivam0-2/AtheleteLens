export function exerciseName(type: string): string {
  const labels: Record<string, string> = {
    push_up: 'Push-up', curl_up: 'Curl-up', vertical_jump: 'Standing vertical jump',
    standing_broad_jump: 'Standing broad jump',
  }
  return labels[type] ?? type.replaceAll('_', ' ')
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'Unavailable'
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value)) return value.join(', ') || 'Unavailable'
  return String(value)
}

export function dateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString()
}
