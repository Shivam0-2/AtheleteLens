import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesPath = resolve(dirname(fileURLToPath(import.meta.url)), '../styles.css')
const styles = readFileSync(stylesPath, 'utf8')

describe('athlete dashboard phone layout rules', () => {
  it('stacks assessment cards and allows dashboard content to shrink and wrap below 680px', () => {
    const phoneRules = [...styles.matchAll(/@media \(max-width: 680px\) \{([\s\S]*?)\n\}/g)]
      .map((match) => match[1])
      .find((rules) => rules.includes('.foundation-dashboard .exercise-grid')) ?? ''

    expect(phoneRules).toContain('.foundation-dashboard .exercise-grid { grid-template-columns: minmax(0, 1fr); }')
    expect(phoneRules).toContain('.foundation-shell .topbar-title { min-width: 0; flex: 1 1 auto; }')
    expect(phoneRules).toContain('.foundation-shell .topbar-actions { flex: 0 0 auto;')
    expect(phoneRules).toContain('.foundation-dashboard .history-main { min-width: 0;')
    expect(phoneRules).toContain('.foundation-dashboard .dashboard-caption { flex-wrap: wrap;')
    expect(phoneRules).toContain('.foundation-dashboard .dashboard-history-entry { grid-template-columns: 36px minmax(0, 1fr);')
    expect(phoneRules).toContain('.dashboard-history-measurement { grid-column: 2;')
    expect(phoneRules).toContain('.foundation-dashboard .dashboard-history-action { grid-column: 2;')
  })

  it('keeps the desktop history row layout while reflowing it at tablet widths', () => {
    expect(styles).toContain('.dashboard-history-entry { min-width: 0; display: grid; grid-template-columns: 38px minmax(0, 1.2fr) minmax(190px, .9fr) auto;')
    const tabletRules = [...styles.matchAll(/@media \(max-width: 900px\) \{([\s\S]*?)\n\}/g)]
      .map((match) => match[1])
      .find((rules) => rules.includes('.foundation-dashboard .dashboard-history-entry')) ?? ''
    expect(tabletRules).toContain('.foundation-dashboard .dashboard-history-entry { grid-template-columns: 38px minmax(0, 1.2fr) minmax(160px, .9fr); }')
    expect(tabletRules).toContain('.foundation-dashboard .dashboard-history-action { grid-column: 2 / 4;')
  })
})
