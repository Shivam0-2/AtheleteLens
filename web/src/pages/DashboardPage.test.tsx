import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthContext'
import { exercises } from '../data/exercises'
import { DashboardPage } from './DashboardPage'

describe('athlete dashboard responsive layout', () => {
  it('keeps all four assessment cards in the dashboard grid', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(AuthProvider, null, createElement(DashboardPage)),
    ))

    expect(html).toContain('class="page-stack foundation-dashboard"')
    for (const exercise of exercises) {
      expect(html).toContain(`href="/assessments/${exercise.key}"`)
    }
  })
})
