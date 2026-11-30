import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Activity, ArrowRight, Clock3, ClipboardList, LoaderCircle, Sparkles } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { getCoachConversation, getCoachConversations, sendCoachMessage, startCoachConversation } from '../api/client'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState, LoadingState } from '../components/ui/States'
import { CoachMarkdown } from '../features/coach/CoachMarkdown'
import type { CoachConversation, CoachConversationSummary, CoachMessage } from '../types'

function friendlyDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString()
}

function titleFromFirstMessage(content: string): string {
  const title = content.trim().replace(/\s+/g, ' ')
  return title.length > 117 ? `${title.slice(0, 114).trimEnd()}…` : title
}

export function ConversationList({
  conversations,
  activeId,
  loading,
  error,
  onRetry,
  onSelect,
}: {
  conversations: CoachConversationSummary[]
  activeId: string | null
  loading: boolean
  error: string | null
  onRetry: () => void
  onSelect: (conversationId: string) => void
}) {
  return <aside className="coach-conversation-panel" aria-label="Conversation history">
    <div className="coach-conversation-heading"><div><span className="page-eyebrow">YOUR COACH</span><h2>Conversations</h2></div></div>
    {loading
      ? <LoadingState label="Loading conversations…" />
      : error
        ? <div className="coach-conversation-error" role="alert"><p>{error}</p><Button variant="secondary" size="sm" onClick={onRetry}><Activity size={14} /> Retry</Button></div>
        : conversations.length === 0
          ? <p className="coach-conversation-empty">Your saved conversations will appear here.</p>
          : <nav className="coach-conversation-list" aria-label="Saved conversations">
            {conversations.map((conversation) => <button
              key={conversation.conversation_id}
              className={`coach-conversation-item${conversation.conversation_id === activeId ? ' is-active' : ''}`}
              type="button"
              onClick={() => onSelect(conversation.conversation_id)}
            >
              <ClipboardList size={16} aria-hidden="true" />
              <span><strong>{conversation.title}</strong><small><Clock3 size={12} />{friendlyDate(conversation.updated_at)} · {conversation.message_count} messages</small></span>
            </button>)}
          </nav>}
  </aside>
}

export function MessageBubble({ message }: { message: CoachMessage }) {
  return <article className={`coach-message coach-message--${message.role}`}>
    <span className="coach-message-role">{message.role === 'assistant' ? 'AthleteLens Coach' : 'You'}</span>
    <div className="coach-message-content">{message.role === 'assistant' ? <CoachMarkdown content={message.content} /> : <p className="coach-user-text">{message.content}</p>}</div>
    <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
  </article>
}

export function CoachPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlConversationId = searchParams.get('conversation_id')
  const urlAssessmentId = searchParams.get('assessment_id')
  const [conversations, setConversations] = useState<CoachConversationSummary[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [listRetry, setListRetry] = useState(0)
  const [active, setActive] = useState<CoachConversation | null>(null)
  const [conversationLoading, setConversationLoading] = useState(false)
  const [pageError, setPageError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [contextStarting, setContextStarting] = useState(false)
  const contextCreationRef = useRef<{ assessmentId: string; promise: Promise<CoachConversation> } | null>(null)

  useEffect(() => {
    let mounted = true
    setListLoading(true)
    setListError(null)
    getCoachConversations().then((items) => {
      if (mounted) setConversations(items)
    }).catch((error: unknown) => {
      if (mounted) setListError(error instanceof Error ? error.message : 'Could not load conversations.')
    }).finally(() => { if (mounted) setListLoading(false) })
    return () => { mounted = false }
  }, [listRetry])

  useEffect(() => {
    if (!urlConversationId) {
      setActive(null)
      setConversationLoading(false)
      return
    }
    if (active?.conversation_id === urlConversationId) return
    let mounted = true
    setConversationLoading(true)
    setPageError(null)
    getCoachConversation(urlConversationId).then((conversation) => {
      if (!mounted) return
      setActive(conversation)
      setConversations((items) => [conversation, ...items.filter((item) => item.conversation_id !== conversation.conversation_id)])
    }).catch((error: unknown) => {
      if (mounted) setPageError(error instanceof Error ? error.message : 'Could not load this conversation.')
    }).finally(() => { if (mounted) setConversationLoading(false) })
    return () => { mounted = false }
  }, [urlConversationId, active?.conversation_id])

  useEffect(() => {
    if (!urlAssessmentId || urlConversationId) {
      if (!urlAssessmentId) setContextStarting(false)
      return
    }
    if (contextCreationRef.current?.assessmentId !== urlAssessmentId) {
      const promise = startCoachConversation(urlAssessmentId)
      contextCreationRef.current = { assessmentId: urlAssessmentId, promise }
    }
    let mounted = true
    setContextStarting(true)
    setPageError(null)
    contextCreationRef.current.promise.then((conversation) => {
      if (!mounted) return
      setActive(conversation)
      setConversations((items) => [conversation, ...items.filter((item) => item.conversation_id !== conversation.conversation_id)])
      setSearchParams({ conversation_id: conversation.conversation_id }, { replace: true })
    }).catch((error: unknown) => {
      if (mounted) setPageError(error instanceof Error ? error.message : 'Could not start an assessment conversation.')
    }).finally(() => { if (mounted) setContextStarting(false) })
    return () => { mounted = false }
  }, [urlAssessmentId, urlConversationId, setSearchParams])

  async function newConversation(assessmentId?: string | null) {
    setStarting(true)
    setPageError(null)
    try {
      const conversation = await startCoachConversation(assessmentId)
      setActive(conversation)
      setConversations((items) => [conversation, ...items.filter((item) => item.conversation_id !== conversation.conversation_id)])
      setSearchParams({ conversation_id: conversation.conversation_id })
      contextCreationRef.current = null
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'Could not start a conversation.')
    } finally {
      setStarting(false)
      setContextStarting(false)
    }
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || !active || sending) return
    setSending(true)
    setPageError(null)
    try {
      const result = await sendCoachMessage(active.conversation_id, content)
      const title = active.title === 'New conversation' ? titleFromFirstMessage(content) : active.title
      const updated: CoachConversation = {
        ...active,
        title,
        updated_at: result.assistant_message.created_at,
        message_count: active.message_count + 2,
        messages: [...active.messages, result.user_message, result.assistant_message],
      }
      setActive(updated)
      setConversations((items) => [updated, ...items.filter((item) => item.conversation_id !== updated.conversation_id)])
      setDraft('')
    } catch (error) {
      setPageError(error instanceof Error ? error.message : 'AI Coach could not respond. Please try again.')
    } finally {
      setSending(false)
    }
  }

  function chooseConversation(conversationId: string) {
    setPageError(null)
    setActive(null)
    setSearchParams({ conversation_id: conversationId })
  }

  return <div className="page-stack foundation-coach">
    <header className="coach-page-heading"><div><span className="page-eyebrow">ATHLETE WORKSPACE</span><h1>AI Coach</h1><p>Talk through your recorded assessments and general training questions.</p></div><Button variant="primary" onClick={() => void newConversation()} disabled={starting || contextStarting}><ArrowRight size={16} /> New conversation</Button></header>
    <Card className="coach-workspace">
      <ConversationList
        conversations={conversations}
        activeId={active?.conversation_id ?? urlConversationId}
        loading={listLoading}
        error={listError}
        onRetry={() => setListRetry((value) => value + 1)}
        onSelect={chooseConversation}
      />
      <section className="coach-chat-panel" aria-label="AI Coach conversation">
        <div className="coach-chat-heading"><div className="coach-mark"><Sparkles size={17} /></div><div><span className="page-eyebrow">GROQCLOUD · ATHLETELENS COACH</span><h2>{active?.title ?? 'A grounded coaching conversation'}</h2></div>{active?.assessment_id && <Badge tone="neutral">Assessment context</Badge>}</div>
        <div className="coach-grounding-note"><strong>Grounded in your account.</strong> When relevant, the coach uses your saved profile and assessments. Measurement coverage describes data availability, not result accuracy. Advice is general and not medical care.</div>
        {pageError && <div className="coach-page-error" role="alert">{pageError}</div>}
        <div className="coach-message-list" aria-live="polite">
          {conversationLoading || contextStarting || (Boolean(urlAssessmentId) && !urlConversationId && !active)
            ? <LoadingState label={contextStarting || (urlAssessmentId && !urlConversationId) ? 'Opening the saved assessment context…' : 'Loading conversation…'} />
            : active
              ? active.messages.length
                ? active.messages.map((message) => <MessageBubble key={message.message_id} message={message} />)
                : <EmptyState title="What would you like to explore?" description={active.assessment_id ? 'This conversation is linked to a saved assessment. Ask about its recorded measurements or limitations.' : 'Ask about a recorded assessment or a general training topic.'} />
              : pageError
                ? <EmptyState title="Conversation not available" description="Choose another saved conversation or start a new one." />
                : <EmptyState title="Start with a question" description="Ask about your saved measurements, how they were collected, or a general training topic." action={<Button variant="secondary" onClick={() => void newConversation()} disabled={starting}><ArrowRight size={15} /> Start a conversation</Button>} />}
          {sending && <div className="coach-generating" role="status"><LoaderCircle size={16} /> Generating a response…</div>}
        </div>
        <form className="coach-composer" onSubmit={(event) => void submitMessage(event)}>
          <label className="coach-composer-label" htmlFor="coach-message">Message the coach</label>
          <textarea id="coach-message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} placeholder={active ? 'Ask a question about your recorded data or training…' : 'Start a conversation to send a message…'} disabled={!active || sending} />
          <div className="coach-composer-footer"><span>{draft.length}/4000 · Do not use for medical advice</span><Button type="submit" variant="primary" disabled={!active || !draft.trim() || sending}><ArrowRight size={15} /> {sending ? 'Generating…' : 'Send'}</Button></div>
        </form>
      </section>
    </Card>
  </div>
}
