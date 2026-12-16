import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { parseInlineTokens, parseMarkdownBlocks } from '../../utils/markdownBlocks';

interface MarkdownMessageProps {
  content: string;
  testId?: string;
}

function renderInline(text: string) {
  const tokens = parseInlineTokens(text);
  return tokens.map((token, idx) => {
    if (token.type === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-slate-50">
          {token.text}
        </strong>
      );
    }
    if (token.type === 'italic') {
      return (
        <em key={idx} className="italic text-slate-200">
          {token.text}
        </em>
      );
    }
    if (token.type === 'code') {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700/70 font-mono text-[12px] text-sky-200"
        >
          {token.text}
        </code>
      );
    }
    if (token.type === 'link') {
      return (
        <a
          key={idx}
          href={token.href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sky-400 underline underline-offset-2 hover:text-sky-300"
        >
          {token.label}
        </a>
      );
    }
    return <span key={idx}>{token.text}</span>;
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 overflow-hidden my-2">
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 text-[11px] text-slate-400">
        <span className="font-mono uppercase tracking-wide">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-slate-300 hover:text-sky-300 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownMessage({ content, testId }: MarkdownMessageProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div data-testid={testId} className="space-y-2.5 text-sm text-slate-100 leading-relaxed break-words">
      {blocks.map((block, index) => {
        if (block.type === 'code') {
          return <CodeBlock key={index} language={block.language} code={block.code} />;
        }
        if (block.type === 'heading') {
          if (block.level === 1) {
            return (
              <h3 key={index} className="text-base font-bold text-slate-50 pt-1">
                {renderInline(block.text)}
              </h3>
            );
          }
          if (block.level === 2) {
            return (
              <h4 key={index} className="text-sm font-bold text-slate-100 pt-1">
                {renderInline(block.text)}
              </h4>
            );
          }
          return (
            <h5 key={index} className="text-sm font-semibold text-slate-200">
              {renderInline(block.text)}
            </h5>
          );
        }
        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={index}
              className="border-l-2 border-sky-400/60 pl-3 py-0.5 text-slate-300 italic whitespace-pre-wrap"
            >
              {renderInline(block.text)}
            </blockquote>
          );
        }
        if (block.type === 'unordered_list') {
          return (
            <ul key={index} className="list-disc pl-5 space-y-1 text-slate-200">
              {block.items.map((item, idx) => (
                <li key={idx}>{renderInline(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ordered_list') {
          return (
            <ol key={index} className="list-decimal pl-5 space-y-1 text-slate-200">
              {block.items.map((item, idx) => (
                <li key={idx}>{renderInline(item)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={index} className="whitespace-pre-wrap">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}
