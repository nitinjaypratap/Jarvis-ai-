import { useMemo, useState } from 'react';
import { Check, Copy, Download, Eye, ShieldAlert, X } from 'lucide-react';
import { parseInlineTokens, parseMarkdownBlocks } from '../../utils/markdownBlocks';
import { detectCodeLanguageMeta, downloadCodeFile } from '../../utils/jarvisAiChat';

interface MarkdownMessageProps {
  content: string;
  testId?: string;
}

const CODE_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'import', 'from', 'export', 'default',
  'async', 'await', 'class', 'extends', 'implements', 'interface', 'type', 'if', 'else',
  'for', 'while', 'switch', 'case', 'break', 'try', 'catch', 'throw', 'new', 'def',
  'print', 'lambda', 'with', 'as', 'public', 'private', 'static', 'void', 'int',
  'val', 'fun', 'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'UPDATE', 'CREATE', 'TABLE',
  'select', 'from', 'where', 'insert', 'into', 'update', 'create', 'table', 'join',
]);

function highlightCodeLine(line: string) {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('//') || trimmed.startsWith('#') || trimmed.startsWith('--')) {
    return <span className="text-slate-500 italic">{line}</span>;
  }

  const parts = line.split(/(\b[A-Za-z_][A-Za-z0-9_]*\b|"[^"]*"|'[^']*'|`[^`]*`|\b\d+(?:\.\d+)?\b)/g);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (
      (part.startsWith('"') && part.endsWith('"')) ||
      (part.startsWith("'") && part.endsWith("'")) ||
      (part.startsWith('`') && part.endsWith('`'))
    ) {
      return (
        <span key={idx} className="text-emerald-300">
          {part}
        </span>
      );
    }
    if (/^\d+(?:\.\d+)?$/.test(part)) {
      return (
        <span key={idx} className="text-amber-300">
          {part}
        </span>
      );
    }
    if (CODE_KEYWORDS.has(part)) {
      return (
        <span key={idx} className="text-violet-300 font-medium">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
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
          className="px-1.5 py-0.5 rounded bg-slate-800/90 border border-slate-700/70 font-mono text-[12px] text-cyan-200"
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
  const [confirmPreview, setConfirmPreview] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const meta = useMemo(() => detectCodeLanguageMeta(language), [language]);
  const canSandboxedPreview = meta.id === 'html';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const lines = useMemo(() => code.split('\n'), [code]);

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/95 overflow-hidden my-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 text-[11px] text-slate-400">
        <span className="font-mono uppercase tracking-wide text-cyan-300">{meta.label}</span>
        <div className="flex items-center gap-3">
          {canSandboxedPreview && !previewOpen && (
            <button
              type="button"
              onClick={() => setConfirmPreview(true)}
              className="inline-flex items-center gap-1 text-slate-300 hover:text-amber-300 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Preview</span>
            </button>
          )}
          {previewOpen && (
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Close Preview</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => downloadCodeFile(code, language)}
            className="inline-flex items-center gap-1 text-slate-300 hover:text-cyan-300 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download .{meta.extension}</span>
          </button>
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
      </div>

      {confirmPreview && (
        <div className="px-3 py-2.5 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            Confirm before rendering generated HTML? Scripts remain sandboxed.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmPreview(false);
                setPreviewOpen(true);
              }}
              className="px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded cursor-pointer"
            >
              Confirm Render
            </button>
            <button
              type="button"
              onClick={() => setConfirmPreview(false)}
              className="px-2.5 py-1 text-[11px] text-slate-300 bg-slate-800 rounded cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {previewOpen && (
        <div className="p-2 bg-white border-b border-slate-800">
          <iframe
            title="Confirmed HTML Preview"
            sandbox=""
            srcDoc={code}
            className="w-full h-56 rounded border border-slate-300 bg-white"
          />
        </div>
      )}

      <pre className="p-3 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
        <code>
          {lines.map((line, i) => (
            <div key={i} className="min-w-max">
              {highlightCodeLine(line)}
              {i < lines.length - 1 ? '\n' : ''}
            </div>
          ))}
        </code>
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
              className="border-l-2 border-cyan-400/60 pl-3 py-0.5 text-slate-300 italic whitespace-pre-wrap"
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
