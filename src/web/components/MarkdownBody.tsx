import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { highlightLine } from '../lib/highlight';

interface MarkdownBodyProps {
  content: string;
}

export function MarkdownBody({ content }: MarkdownBodyProps) {
  return (
    <div className="md-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            return (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            return <img src={src} alt={alt ?? ''} loading="lazy" />;
          },
          code({ className, children }) {
            const match = /language-([a-z0-9_+-]+)/i.exec(className ?? '');
            const raw = String(children).replace(/\n$/, '');
            const isBlock = Boolean(match) || raw.includes('\n');

            if (!isBlock) {
              return <code className="md-inline-code">{children}</code>;
            }

            const lang = match?.[1] ?? 'plaintext';
            const lines = raw.split('\n');
            return (
              <div className="md-code-block">
                {match && <span className="md-code-lang-tag">{lang}</span>}
                <pre>
                  <code>
                    {lines.map((line, idx) => (
                      <div
                        key={idx}
                        dangerouslySetInnerHTML={{
                          __html: highlightLine(line, lang),
                        }}
                      />
                    ))}
                  </code>
                </pre>
              </div>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
