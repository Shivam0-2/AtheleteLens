import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { CoachPage, ConversationList, MessageBubble } from './CoachPage'
import type { CoachConversationSummary, CoachMessage } from '../types'

function render(path = '/coach'): string {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(CoachPage)))
}

describe('AI Coach workspace', () => {
  it('shows conversation loading, grounded context notice, and disabled composer initially', () => {
    const html = render()
    expect(html).toContain('Loading conversations')
    expect(html).toContain('Grounded in your account')
    expect(html).toContain('Start with a question')
    expect(html).toContain('Message the coach')
    expect(html).toContain('disabled')
  })

  it('recognizes contextual assessment entry through the URL query', () => {
    const html = render('/coach?assessment_id=0123456789abcdef0123456789abcdef')
    expect(html).toContain('Opening the saved assessment context')
    expect(html).toContain('Do not use for medical advice')
  })

  it('renders separate history and chat regions for the workspace', () => {
    const html = render()
    expect(html).toContain('class="ui-card coach-workspace"')
    expect(html).toContain('aria-label="Conversation history"')
    expect(html).toContain('aria-label="AI Coach conversation"')
  })

  it('renders conversation error, empty, populated, and message states', () => {
    const renderList = (props: {
      conversations: CoachConversationSummary[]; loading: boolean; error: string | null
    }) => renderToStaticMarkup(createElement(ConversationList, {
      ...props, activeId: null, onRetry: () => {}, onSelect: () => {},
    }))
    expect(renderList({ conversations: [], loading: false, error: null })).toContain('Your saved conversations will appear here.')
    expect(renderList({ conversations: [], loading: false, error: 'History is unavailable.' })).toContain('role="alert"')
    const saved: CoachConversationSummary = {
      conversation_id: 'a'.repeat(32), title: 'Jump discussion', assessment_id: null,
      created_at: '2026-11-30T10:00:00Z', updated_at: '2026-11-30T10:00:00Z', message_count: 2,
    }
    expect(renderList({ conversations: [saved], loading: false, error: null })).toContain('Jump discussion')
    const message: CoachMessage = {
      message_id: 'b'.repeat(32), role: 'assistant', content: 'Recorded data:\n\nFour repetitions.',
      created_at: '2026-11-30T10:00:00Z',
    }
    const bubble = renderToStaticMarkup(createElement(MessageBubble, { message }))
    expect(bubble).toContain('AthleteLens Coach')
    expect(bubble).toContain('Four repetitions.')
    const userBubble = renderToStaticMarkup(createElement(MessageBubble, {
      message: { ...message, role: 'user', content: '**User text stays plain** <img src=x onerror=alert(1)>' },
    }))
    expect(userBubble).toContain('coach-message--user')
    expect(userBubble).toContain('**User text stays plain**')
    expect(userBubble).not.toContain('<img')
  })
})
