import ReactMarkdown, { type Components } from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

function normalizeBreakTags(markdown: string): string {
  // Treat common model-generated HTML line break spellings as a Markdown hard break.
  return markdown.replace(/<br\s*\/?>/gi, '  \n')
}

const components: Components = {
  a: ({ node: _node, ...props }) => <a {...props} rel="noopener noreferrer" />,
  table: ({ node: _node, ...props }) => <div className="coach-markdown-table-wrap"><table {...props} /></div>,
}

/** Safe Markdown presentation: raw HTML is not parsed, and the resulting tree is sanitized. */
export function CoachMarkdown({ content }: { content: string }) {
  return <div className="coach-markdown">
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeSanitize]}
      skipHtml
      components={components}
    >{normalizeBreakTags(content)}</ReactMarkdown>
  </div>
}
