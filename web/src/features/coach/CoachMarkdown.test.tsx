import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CoachMarkdown } from './CoachMarkdown'

function render(content: string): string {
  return renderToStaticMarkup(createElement(CoachMarkdown, { content }))
}

describe('CoachMarkdown', () => {
  it('renders common Markdown and GitHub-flavored tables', () => {
    const html = render([
      '# Summary',
      '',
      '**Bold** and *italic* with `inline code`.',
      '',
      '- First item',
      '- Second item',
      '',
      '1. One',
      '2. Two',
      '',
      '[A safe link](https://example.com)',
      '',
      '> A measured limitation.',
      '',
      '| Measure | Value |',
      '| --- | ---: |',
      '| Repetitions | 4 |',
      '',
      '```text',
      'literal <script> code',
      '```',
    ].join('\n'))

    expect(html).toContain('<h1>Summary</h1>')
    expect(html).toContain('<strong>Bold</strong>')
    expect(html).toContain('<em>italic</em>')
    expect(html).toContain('<code>inline code</code>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<ol>')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('<blockquote>')
    expect(html).toContain('class="coach-markdown-table-wrap"><table>')
    expect(html).toContain('<pre><code')
  })

  it('converts literal break tags and paragraph spacing to safe line breaks', () => {
    const html = render('First line<br>Second line<br />Third line\n\nNew paragraph.')
    expect(html.match(/<br\s*\/>/g)).toHaveLength(2)
    expect(html).toContain('<p>New paragraph.</p>')
  })

  it('does not render or execute raw HTML or unsafe link protocols', () => {
    const html = render('<img src=x onerror="alert(1)"><script>alert(1)</script>\n\n[bad](javascript:alert%281%29)')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('onerror')
    expect(html).not.toContain('href="javascript:')
  })
})
