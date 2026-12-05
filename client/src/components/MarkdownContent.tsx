import React, { useMemo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CheckIcon, CopyIcon } from './icons';

const KEYWORD_SET = new Set([
  'import',
  'from',
  'export',
  'default',
  'const',
  'let',
  'var',
  'function',
  'async',
  'await',
  'return',
  'if',
  'else',
  'for',
  'while',
  'switch',
  'case',
  'break',
  'continue',
  'try',
  'catch',
  'finally',
  'throw',
  'new',
  'class',
  'extends',
  'implements',
  'interface',
  'type',
  'enum',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'None',
  'True',
  'False',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'UPDATE',
  'DELETE',
  'JOIN',
  'CREATE',
  'TABLE',
  'fn',
  'pub',
  'struct',
  'impl',
  'func',
  'package',
]);

const TOKEN_RE =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm;

function renderHighlightedLine(line: string, highlight: boolean): React.ReactNode {
  if (!highlight || !line) return line || '\n';
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const tok = match[0];
    let cls = '';
    if (tok.startsWith('//') || tok.startsWith('#')) {
      cls = 'text-slate-500 italic';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = 'text-emerald-300';
    } else if (/^\d/.test(tok)) {
      cls = 'text-amber-300';
    } else if (KEYWORD_SET.has(tok)) {
      cls = 'text-violet-300';
    }
    parts.push(
      cls ? (
        <span key={keyIdx++} className={cls}>
          {tok}
        </span>
      ) : (
        tok
      ),
    );
    lastIndex = TOKEN_RE.lastIndex;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts.length > 0 ? parts : line;
}

const HIGHLIGHT_LANGS = new Set([
  'ts',
  'tsx',
  'typescript',
  'js',
  'jsx',
  'javascript',
  'json',
  'bash',
  'sh',
  'zsh',
  'shell',
  'py',
  'python',
  'sql',
  'go',
  'rust',
  'rs',
  'css',
  'yaml',
  'yml',
]);

const CodeBlock: React.FC<{ language: string; code: string }> = React.memo(({ language, code }) => {
  const [copied, setCopied] = useState(false);
  const cleanCode = code.replace(/\n$/, '');
  const normLang = language.toLowerCase();
  const enableHighlight = !normLang || HIGHLIGHT_LANGS.has(normLang);

  const { lineCount, renderedLines } = useMemo(() => {
    const lines = cleanCode.split('\n');
    return {
      lineCount: lines.length,
      renderedLines: lines.map((line, idx) => (
        <div key={idx} className="whitespace-pre">
          {renderHighlightedLine(line, enableHighlight)}
        </div>
      )),
    };
  }, [cleanCode, enableHighlight]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(cleanCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="my-2 rounded-xl overflow-hidden border border-slate-800/90 bg-[#151821] text-slate-100 shadow-xs not-prose">
      <div className="px-3 py-1.5 bg-[#1d2230] border-b border-slate-800/80 flex items-center justify-between gap-2 text-[10.5px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-semibold tracking-wide text-indigo-300 uppercase">
            {language || 'code'}
          </span>
          <span className="text-slate-500 font-mono">{lineCount} 行</span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          {copied ? <CheckIcon size={11} className="text-emerald-400" /> : <CopyIcon size={11} />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <div className="overflow-x-auto px-3 py-2.5 text-[12px] leading-[1.55] font-mono">
        <pre className="m-0 bg-transparent p-0">
          <code>{renderedLines}</code>
        </pre>
      </div>
    </div>
  );
});

const REMARK_PLUGINS = [remarkGfm];
const MARKDOWN_COMPONENTS: Components = {
  pre({ children }) {
    const child = React.Children.toArray(children)[0];
    if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)) {
      const cls = child.props.className || '';
      const match = /language-([\w-]+)/.exec(cls);
      const raw = Array.isArray(child.props.children)
        ? child.props.children.join('')
        : String(child.props.children ?? '');
      return <CodeBlock language={match?.[1] || ''} code={raw} />;
    }
    return (
      <pre className="bg-[#151821] text-slate-100 rounded-xl p-3 overflow-x-auto">
        {children}
      </pre>
    );
  },
  code({ className, children, ...props }) {
    return (
      <code
        className={`bg-indigo-50/85 text-indigo-700 px-1.5 py-0.5 rounded-md font-mono text-[12px] before:content-none after:content-none ${className || ''}`}
        {...props}
      >
        {children}
      </code>
    );
  },
};

export const MarkdownContent: React.FC<{ content: string }> = React.memo(({ content }) => (
  <div className="prose prose-sm max-w-none prose-p:my-1 prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-pre:p-0 prose-pre:bg-transparent">
    <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
      {content}
    </ReactMarkdown>
  </div>
));
