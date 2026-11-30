import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthContext'
import { AssessmentPage } from './AssessmentPage'

function renderCurlUpSetup(): string {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/assessments/curlups'] },
    createElement(AuthProvider, null,
      createElement(Routes, null,
        createElement(Route, { path: '/assessments/:exercise', element: createElement(AssessmentPage) }),
      ),
    ),
  ))
}

describe('curl-up assessment setup', () => {
  it('does not expose threshold inputs or numeric values to athletes', () => {
    const html = renderCurlUpSetup()
    expect(html).toContain('The existing AthleteLens experimental protocol settings are applied automatically')
    expect(html).not.toContain('extended-angle')
    expect(html).not.toContain('flexed-angle')
    expect(html).not.toContain('115')
    expect(html).not.toContain('100')
  })
})
