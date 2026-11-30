import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { VideoPicker } from './VideoPicker'

function renderPicker(file: File | null): string {
  return renderToStaticMarkup(createElement(VideoPicker, { file, onFileSelected: () => {} }))
}

describe('VideoPicker', () => {
  it('renders the file supplied by its parent', () => {
    const html = renderPicker(new File(['video'], 'session.mkv', { type: 'video/x-matroska' }))
    expect(html).toContain('session.mkv')
    expect(html).toContain('Ready to submit')
    expect(html).toContain('Remove video')
  })

  it('shows the empty state when the parent clears a previously selected file', () => {
    const selectedHtml = renderPicker(new File(['video'], 'session.mp4', { type: 'video/mp4' }))
    const clearedHtml = renderPicker(null)
    expect(selectedHtml).toContain('session.mp4')
    expect(clearedHtml).not.toContain('session.mp4')
    expect(clearedHtml).toContain('Drop your video here')
  })

  it('advertises the same explicit file suffixes as the assessment validator', () => {
    const html = renderPicker(null)
    expect(html).toContain('accept=".avi,.m4v,.mkv,.mov,.mp4,.webm"')
    expect(html).toContain('MP4, MOV, AVI, MKV, M4V, or WebM')
  })
})
