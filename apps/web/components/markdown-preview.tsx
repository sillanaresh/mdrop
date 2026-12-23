"use client"

import { memo } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

export default memo(function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
          img: ({ node: _node, alt, ...props }) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img {...props} alt={alt ?? ""} loading="lazy" referrerPolicy="no-referrer" />
          ),
          // A wide table scrolls by itself, so the page never does.
          table: ({ node: _node, ...props }) => <div className="table" tabIndex={0} role="group" aria-label="Table"><table {...props} /></div>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
})
