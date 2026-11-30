import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesPath = resolve(dirname(fileURLToPath(import.meta.url)), '../styles.css')
const styles = readFileSync(stylesPath, 'utf8')

describe('athlete dashboard phone layout rules', () => {
  it('stacks assessment cards and allows dashboard content to shrink and wrap below 680px', () => {
    const phoneRules = styles.match(/@media \(max-width: 680px\) \{([\s\S]*?)\n\}/)?.[1] ?? ''

    expect(phoneRules).toContain('.foundation-dashboard .exercise-grid { grid-template-columns: minmax(0, 1fr); }')
    expect(phoneRules).toContain('.foundation-shell .topbar-title { min-width: 0; flex: 1 1 auto; }')
    expect(phoneRules).toContain('.foundation-shell .topbar-actions { flex: 0 0 auto;')
    expect(phoneRules).toContain('.foundation-dashboard .history-main { min-width: 0;')
    expect(phoneRules).toContain('.foundation-dashboard .dashboard-caption { flex-wrap: wrap;')
  })
})
