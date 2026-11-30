import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { ExerciseCard } from './ExerciseCard'
import { exercises } from '../data/exercises'

function renderCards(): string {
  return renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement('div', null, exercises.map((exercise, index) => createElement(ExerciseCard, { key: exercise.key, exercise, index }))),
  ))
}

describe('ExerciseCard', () => {
  it('renders all exercise routes as full, named keyboard-accessible links', () => {
    const html = renderCards()
    for (const exercise of exercises) {
      expect(html).toContain(`href="/assessments/${exercise.key}"`)
      expect(html).toContain(`aria-labelledby="exercise-card-title-${exercise.key}"`)
      expect(html).toContain(exercise.name)
      expect(html).toContain(exercise.description)
      expect(html).toContain(exercise.focus)
    }
    expect((html.match(/<a /g) ?? [])).toHaveLength(4)
  })

  it('uses category tags without adding fabricated performance statistics', () => {
    const html = renderCards()
    expect((html.match(/library-exercise-category/g) ?? [])).toHaveLength(4)
    expect(html).not.toMatch(/\b(?:repetitions|score|percentile|ranking)\s*[:\d]/i)
  })
})
