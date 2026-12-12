import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { ExternalLink } from 'lucide-react';
import { CodeCanvas } from '../CodeCanvas';

export const markdownComponents = {
  p: ({ children }: any) => (
    <p className="mb-3 last:mb-0 leading-relaxed text-gray-100 break-words">{children}</p>
  ),
  ul: ({ children }: any) => (
    <ul className="list-disc list-inside space-y-1.5 my-2.5 text-gray-200 pl-1 break-words">
      {children}
    </ul>
  ),
  ol: ({ children }: any) => (
    <ol className="list-decimal list-inside space-y-1.5 my-2.5 text-gray-200 pl-1 break-words">
      {children}
    </ol>
  ),
  li: ({ children }: any) => <li className="leading-relaxed break-words">{children}</li>,
  strong: ({ children }: any) => (
    <strong className="font-semibold text-emerald-300">{children}</strong>
  ),
  em: ({ children }: any) => <em className="italic text-cyan-200">{children}</em>,
  pre: ({ node, children }: any) => {
    const codeNode = node?.children?.[0];
    if (codeNode && codeNode.type === 'element' && codeNode.tagName === 'code') {
      const classNames: string[] = Array.isArray(codeNode.properties?.className)
        ? codeNode.properties.className
        : typeof codeNode.properties?.className === 'string'
          ? [codeNode.properties.className]
          : [];
      const lang = classNames
        .map((c: string) => /language-([^\s]+)/.exec(c)?.[1])
        .find(Boolean);
      const extractText = (n: any): string => {
        if (!n) return '';
        if (n.type === 'text') return n.value || '';
        if (Array.isArray(n.children)) return n.children.map(extractText).join('');
        return '';
      };
      const rawCode = extractText(codeNode).replace(/\n$/, '');
      return <CodeCanvas code={rawCode} language={lang || 'code'} />;
    }
    return <pre className="my-2.5 overflow-x-auto">{children}</pre>;
  },
  code: ({ className, children }: any) => {
    const match = /language-([^\s]+)/.exec(className || '');
    const raw = String(children ?? '');
    const isMultiLine = raw.includes('\n');
    if (match || isMultiLine) {
      return (
        <CodeCanvas
          code={raw.replace(/\n$/, '')}
          language={match ? match[1] : 'code'}
        />
      );
    }
    return (
      <code className="px-1.5 py-0.5 rounded bg-gray-800/90 text-emerald-300 font-mono text-[11px] sm:text-xs border border-gray-700/50 break-all">
        {children}
      </code>
    );
  },
  blockquote: ({ children }: any) => (
    <blockquote className="border-l-2 border-emerald-500/60 pl-3 italic text-gray-300 my-2">
      {children}
    </blockquote>
  ),
  h1: ({ children }: any) => (
    <h1 className="text-base font-bold text-white mb-2 break-words">{children}</h1>
  ),
  h2: ({ children }: any) => (
    <h2 className="text-sm font-bold text-emerald-400 mb-1.5 break-words">{children}</h2>
  ),
  h3: ({ children }: any) => (
    <h3 className="text-xs font-bold text-cyan-300 mb-1 break-words">{children}</h3>
  ),
  hr: () => <hr className="my-3 border-gray-800" />,
  table: ({ children }: any) => (
    <div className="w-full overflow-x-auto max-w-full my-3 rounded-xl border border-gray-800 bg-[#080B12]/95 shadow-lg shadow-black/40">
      <table className="min-w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }: any) => (
    <thead className="bg-[#101726] text-emerald-300 font-semibold border-b border-gray-800">
      {children}
    </thead>
  ),
  tbody: ({ children }: any) => (
    <tbody className="divide-y divide-gray-800/70 text-gray-200">
      {children}
    </tbody>
  ),
  tr: ({ children }: any) => (
    <tr className="hover:bg-emerald-950/25 transition-colors">
      {children}
    </tr>
  ),
  th: ({ children }: any) => (
    <th className="px-3.5 py-2.5 text-[11px] sm:text-xs font-bold tracking-wider text-emerald-400 uppercase bg-[#101726]/90 border-r border-gray-800/60 last:border-r-0">
      {children}
    </th>
  ),
  td: ({ children }: any) => (
    <td className="px-3.5 py-2.5 text-xs text-gray-200 border-r border-gray-800/60 last:border-r-0 whitespace-normal leading-relaxed">
      {children}
    </td>
  ),
  a: ({ href, children }: any) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-emerald-400 hover:text-emerald-300 underline underline-offset-2 inline-flex items-center gap-1 font-medium break-all"
    >
      {children}
      <ExternalLink className="w-3 h-3 inline shrink-0 opacity-70" />
    </a>
  ),
  del: ({ children }: any) => (
    <del className="line-through text-gray-500">{children}</del>
  ),
  math: ({ children }: any) => (
    <div className="overflow-x-auto w-full py-2 my-2 text-center">{children}</div>
  ),
  inlineMath: ({ children }: any) => (
    <span className="inline-block px-0.5">{children}</span>
  ),
  div: ({ className, children, ...props }: any) => {
    if (className?.includes('math') || className?.includes('katex')) {
      return (
        <div className="overflow-x-auto w-full py-2 my-2 text-center" {...props}>
          {children}
        </div>
      );
    }
    return (
      <div className={className} {...props}>
        {children}
      </div>
    );
  },
};

/**
 * Prétraite le texte Markdown pour convertir proprement les notations LaTeX
 * (\( ... \), \[ ... \], et expressions \displaystyle sans délimiteurs)
 * en syntaxe standard $inline$ et $$bloc$$ reconnue par remark-math et rehype-katex,
 * sans jamais corrompre les formules contenant déjà des délimiteurs $ ou $$.
 */
function formatMarkdownMathSegment(segment: string): string {
  let formatted = segment;

  // 1. Convertit les blocs LaTeX \[ ... \] en $$ ... $$
  formatted = formatted.replace(/\\\[([\s\S]*?)\\\]/g, (_match, math) => `$$\n${math.trim()}\n$$`);

  // 2. Convertit les expressions LaTeX en ligne \( ... \) en $ ... $
  formatted = formatted.replace(/\\\(([\s\S]*?)\\\)/g, (_match, math) => `$${math.trim()}$`);

  // 3. Détecte les lignes isolées débutant par \displaystyle sans $
  const lines = formatted.split('\n');
  const processed = lines.map(line => {
    const trimmed = line.trim();
    if (
      !trimmed ||
      trimmed.startsWith('```') ||
      trimmed.startsWith('>') ||
      /^[-*+]\s/.test(trimmed) ||
      /^\d+[.)]\s/.test(trimmed) ||
      trimmed.includes('$')
    ) {
      return line;
    }

    if (trimmed.startsWith('\\displaystyle') && !trimmed.includes('$')) {
      return `$$\n${trimmed}\n$$`;
    }
    if (
      trimmed.startsWith('\\begin{') &&
      !trimmed.includes('$') &&
      /\\end\{(?:matrix|pmatrix|bmatrix|cases|aligned|align|equation)\*?\}$/.test(trimmed)
    ) {
      return `$$\n${trimmed}\n$$`;
    }

    // Certains modèles renvoient directement « f(x)=... » avec des commandes
    // LaTeX, sans aucun délimiteur. On ne convertit que les lignes contenant
    // des marqueurs mathématiques explicites afin de préserver le Markdown.
    const contientCommandeLatex = /\\(?:frac|sqrt|sum|prod|int|lim|cdot|times|div|pm|leq|geq|neq|approx|infty|alpha|beta|gamma|delta|Delta|theta|lambda|mu|pi|sigma|omega|bigl|bigr|left|right)\b/.test(trimmed);
    const contientStructureMath = /[A-Za-z0-9)\]}]\s*[_^]\s*[A-Za-z0-9({[]/.test(trimmed);
    const contientEgalite = /[A-Za-z0-9)\]}]\s*=\s*[^=]/.test(trimmed);
    if ((contientCommandeLatex || contientStructureMath) && contientEgalite) {
      const indentation = line.match(/^\s*/)?.[0] || '';
      return `${indentation}$${trimmed}$`;
    }

    // Symboles LaTeX isolés dans une phrase : \Delta, \alpha, \infty,
    // \frac{a}{b} et \sqrt{x} doivent aussi être interprétés sans exiger
    // que le modèle entoure toute la phrase avec des dollars.
    const latexToken = /\\(?:frac\{[^{}]+\}\{[^{}]+\}|sqrt(?:\[[^\]]+\])?\{[^{}]+\}|(?:alpha|beta|gamma|delta|Delta|theta|lambda|mu|pi|sigma|omega|infty|le|ge|leq|geq|neq|approx|pm|times|cdot))\b/g;
    if (latexToken.test(trimmed)) {
      return line.replace(latexToken, token => `$${token}$`);
    }

    // Équations courtes sans commande LaTeX, par exemple x^2 ou a_1.
    if (/^[A-Za-zÀ-ÿ](?:\([^)]*\))?\s*[_^]\s*(?:\{[^{}]+\}|[A-Za-z0-9+-]+)\s*$/.test(trimmed)) {
      const indentation = line.match(/^\s*/)?.[0] || '';
      return `${indentation}$${trimmed}$`;
    }

    return line;
  });

  return processed.join('\n');
}

export function formatMarkdownMath(content: string): string {
  if (!content) return '';

  // Protège les blocs de code ```...``` et le code en ligne `...` contre toute transformation LaTeX
  const parts = content.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : formatMarkdownMathSegment(part)))
    .join('');
}

interface MarkdownErrorBoundaryProps {
  children: React.ReactNode;
  rawText: string;
}

interface MarkdownErrorBoundaryState {
  hasError: boolean;
}

/**
 * Barrière de sécurité pour isoler tout problème de rendu Markdown ou KaTeX.
 * En cas de formule mal formée, affiche le texte brut sans jamais crasher l'interface.
 */
export class MarkdownErrorBoundary extends React.Component<
  MarkdownErrorBoundaryProps,
  MarkdownErrorBoundaryState
> {
  constructor(props: MarkdownErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: any) {
    console.warn('Erreur interceptée par MarkdownErrorBoundary :', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="text-gray-100 text-xs sm:text-sm leading-relaxed break-words whitespace-pre-wrap">
          {this.props.rawText}
        </div>
      );
    }
    return this.props.children;
  }
}

export const MarkdownMessage: React.FC<{ text: string }> = ({ text }) => (
  <div className="text-gray-100 break-words">
    <MarkdownErrorBoundary rawText={text}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={markdownComponents}
      >
        {formatMarkdownMath((text && text.trim()) || '')}
      </ReactMarkdown>
    </MarkdownErrorBoundary>
  </div>
);
