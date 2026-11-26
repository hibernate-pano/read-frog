import ReactMarkdown, { type Components } from "react-markdown"

interface MarkdownRendererProps {
  content: string
  className?: string
}

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mt-6 mb-4 border-b border-border pb-2 text-heading font-medium text-foreground first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-5 mb-3 text-heading font-medium text-foreground first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-2 text-body font-medium text-foreground first:mt-0">{children}</h3>
  ),
  h4: ({ children }) => (
    <h4 className="mt-4 mb-2 text-body text-muted-foreground first:mt-0">{children}</h4>
  ),
  p: ({ children }) => <p className="mt-3 mb-3 text-body text-foreground first:mt-0">{children}</p>,
  ul: ({ children }) => <ul className="mt-3 mb-3 space-y-2 first:mt-0">{children}</ul>,
  ol: ({ children }) => <ol className="mt-3 mb-3 space-y-2 first:mt-0">{children}</ol>,
  li: ({ children }) => (
    <li className="flex items-start text-body">
      <span className="mt-2 mr-3 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-muted-foreground/40"></span>
      <span className="flex-1">{children}</span>
    </li>
  ),
  strong: ({ children }) => <strong className="font-medium">{children}</strong>,
  em: ({ children }) => <em>{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="mt-3 mb-3 border-l-2 border-muted-foreground/40 py-1 pl-3 text-body text-foreground first:mt-0">
      {children}
    </blockquote>
  ),
}

export function MarkdownRenderer({ content, className = "" }: MarkdownRendererProps) {
  return (
    <div className={`markdown-content ${className}`}>
      <ReactMarkdown components={MARKDOWN_COMPONENTS}>{content}</ReactMarkdown>
    </div>
  )
}
