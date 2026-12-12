import React, { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import {
  Send,
  Loader2,
  Menu,
  Trash2,
  Mic,
  MicOff,
  Volume2,
  Sparkles,
  Brain,
  ThumbsUp,
  ThumbsDown,
  ArrowUp,
  ArrowDown,
  CornerDownLeft,
  Share2,
  Copy,
  Check,
  History,
  Plus,
  X,
  MessageSquare,
  Clock,
  Pencil,
  Search,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Lightbulb,
  Compass,
  Layers,
  Eye,
  Workflow,
  MessageSquarePlus,
  RefreshCw,
  Wrench,
  ShieldCheck,
  Paperclip,
  Library,
  Download,
  FileCode,
  Square,
} from 'lucide-react';
import { ChatMessage, ChatThread, PendingAgentAction, ToolExecutionTrace, TtsVoiceName } from '../types/kaderbot';
import { CodeCanvas } from './CodeCanvas';
import { LocalMoveInSheet } from './LocalMoveIn';
import type { LocalResourceDownloadProgress } from '../services/localResourceDownloader';
import { searchRecords } from '../services/miniSearch';
import { apiService } from '../services/apiService';
import {
  DEFAULT_TTS_VOICE,
  getTtsPlaybackState,
  playTtsSpeech,
  stopTtsSpeech,
  subscribeTtsPlayback,
  type TtsPlaybackState,
} from '../services/ttsService';
import {
  FeedbackRating,
  loadLocalFeedbackVotes,
  saveLocalFeedbackVote,
  submitUserFeedback,
} from '../services/feedbackService';

const markdownComponents = {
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

function formatMarkdownMath(content: string): string {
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
class MarkdownErrorBoundary extends React.Component<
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

interface ThinkingAccordionProps {
  thinkingStatus?: string;
}

const ReflectionLine: React.FC<{ complete?: boolean; status?: string }> = ({ complete = false, status }) => (
  <div className="flex items-center gap-2 px-1 py-1.5 text-sm text-gray-500 animate-in fade-in">
    <span className={`w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 ${complete ? '' : 'animate-pulse'}`} />
    <span>{complete ? 'Réflexion terminée' : status || 'Réfléchis'}</span>
  </div>
);

const publicToolLabel = (tool: string) => {
  const labels: Record<string, string> = {
    search_web: 'Recherche web',
    search_news: 'Recherche actualités',
    open_url: 'Lecture d’une page',
    memo_lookup: 'Recherche mémoire',
    memo_store: 'Mémorisation',
    link_concepts: 'Association d’idées',
    create_note: 'Création d’une note',
    search_notes: 'Recherche dans les notes',
    create_event: 'Création d’un événement',
    list_events: 'Lecture de l’agenda',
    send_message: 'Préparation d’un message',
  };
  return labels[tool] || 'Exécution d’un outil';
};

const PublicReflectionTimeline: React.FC<{ toolTrace?: ToolExecutionTrace[] }> = ({ toolTrace }) => {
  const [isOpen, setIsOpen] = useState(false);
  const steps = toolTrace && toolTrace.length > 0
    ? toolTrace.map(trace => ({
        label: publicToolLabel(trace.tool),
        success: trace.status !== 'error' && !trace.errorMsg,
      }))
    : [
        { label: 'Analyse de la demande', success: true },
        { label: 'Recherche dans la mémoire', success: true },
        { label: 'Synthèse de la réponse', success: true },
      ];

  return (
    <div className="w-full max-w-xl mb-1">
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="inline-flex items-center gap-2 px-1 py-1.5 text-sm text-gray-500 hover:text-gray-300 transition text-left"
        aria-expanded={isOpen}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
        <span>Réflexion terminée</span>
        {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>
      {isOpen && (
        <div className="ml-0.5 mt-1 mb-2 pl-4 border-l border-emerald-500/25 space-y-1.5 animate-in fade-in duration-150">
          {steps.map((step, index) => (
            <div key={`${step.label}-${index}`} className="flex items-center gap-2 text-xs text-gray-500">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${step.success ? 'bg-emerald-400' : 'bg-rose-400'}`} />
              <span>{step.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * Composant Accordéon repliable affiché pendant que XHYBRIS Nova réfléchit (live thinking).
 * Permet de cliquer sur "Réflexion" pour voir les détails en direct de l'étape de raisonnement.
 */
const ThinkingAccordion: React.FC<ThinkingAccordionProps> = ({ thinkingStatus }) => {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="flex flex-col items-start space-y-1.5 animate-in fade-in max-w-full sm:max-w-xl">
      <div className="flex items-center gap-1.5 px-1">
        <span className="text-[11px] font-semibold text-emerald-400">XHYBRIS Nova</span>
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
        <span className="text-[10px] text-gray-500 font-mono">Boucle ReAct active</span>
      </div>

      <div className="w-full bg-[#0E131F] border border-emerald-500/35 rounded-2xl p-2.5 sm:p-3 shadow-lg shadow-emerald-950/20">
        {/* En-tête de l'accordéon cliquable */}
        <button
          type="button"
          onClick={() => setIsOpen(prev => !prev)}
          className="w-full flex items-center justify-between gap-3 text-left group cursor-pointer"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center shrink-0">
              <Brain className="w-4 h-4 text-emerald-400 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-white tracking-wide">
                  Réflexion
                </span>
                <div className="flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
              <p className="text-[11px] text-emerald-300/90 truncate font-medium mt-0.5">
                {thinkingStatus || 'Décomposition de la tâche et analyse des intentions...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0 text-gray-400 group-hover:text-emerald-300 text-xs transition">
            <span className="text-[10px] text-gray-400 hidden sm:inline">
              {isOpen ? 'Masquer' : 'Détails de l’étape'}
            </span>
            {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </button>

        {/* Détails déroulants du raisonnement ReAct pendant la réflexion */}
        {isOpen && (
          <div className="mt-3 pt-3 border-t border-gray-800/80 space-y-2.5 animate-in fade-in duration-200">
            <div className="flex items-center justify-between text-[10px] text-gray-400 font-mono">
              <span className="flex items-center gap-1 text-emerald-400 font-medium">
                <Workflow className="w-3 h-3" />
                Cycle ReAct (Jusqu'à 25 itérations)
              </span>
              <span>Étape en cours</span>
            </div>

            {/* Barre de progression visuelle animée */}
            <div className="w-full h-1 bg-gray-900 rounded-full overflow-hidden">
              <div className="h-full bg-linear-to-r from-emerald-500 via-cyan-400 to-emerald-400 animate-pulse w-3/4 rounded-full" />
            </div>

            {/* Décomposition des étapes du raisonnement */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
              <div className="p-2 rounded-lg bg-[#080B12] border border-gray-800/80">
                <div className="flex items-center gap-1.5 text-emerald-300 font-medium mb-0.5">
                  <Lightbulb className="w-3.5 h-3.5 text-amber-400" />
                  <span>1. Pensée (Thought)</span>
                </div>
                <p className="text-gray-400 text-[10px] leading-tight">
                  Décomposition du problème et formulation d'objectifs ciblés.
                </p>
              </div>

              <div className="p-2 rounded-lg bg-[#080B12] border border-gray-800/80">
                <div className="flex items-center gap-1.5 text-cyan-300 font-medium mb-0.5">
                  <Compass className="w-3.5 h-3.5 text-cyan-400" />
                  <span>2. Action (Outils)</span>
                </div>
                <p className="text-gray-400 text-[10px] leading-tight">
                  Appel des outils : Mémoire cognitive, Brave Search ou lecture d'URLs.
                </p>
              </div>

              <div className="p-2 rounded-lg bg-[#080B12] border border-gray-800/80">
                <div className="flex items-center gap-1.5 text-emerald-300 font-medium mb-0.5">
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <span>3. Observation</span>
                </div>
                <p className="text-gray-400 text-[10px] leading-tight">
                  Extraction et examen rigoureux des faits et détection d'incidents.
                </p>
              </div>

              <div className="p-2 rounded-lg bg-[#080B12] border border-gray-800/80">
                <div className="flex items-center gap-1.5 text-purple-300 font-medium mb-0.5">
                  <Layers className="w-3.5 h-3.5 text-purple-400" />
                  <span>4. Adaptation</span>
                </div>
                <p className="text-gray-400 text-[10px] leading-tight">
                  Ajustement de stratégie et pivot vers la synthèse finale.
                </p>
              </div>
            </div>

            <div className="text-[10px] text-gray-500 italic text-center pt-1">
              XHYBRIS Nova adapte sa stratégie à chaque retour d'outil jusqu'à résolution complète.
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface AgentTraceAccordionProps {
  toolTrace: ToolExecutionTrace[];
}

/**
 * Composant Accordéon repliable "Réflexion" pour afficher la décomposition ReAct complète dans le message du bot.
 * Replié par défaut avec intitulé "Réflexion : X étapes de raisonnement (ReAct)".
 * Déplie au clic la pensée, l'action, l'observation et l'adaptation de stratégie pour chaque étape.
 */
const AgentTraceAccordion: React.FC<AgentTraceAccordionProps> = ({ toolTrace }) => {
  const [isOpen, setIsOpen] = useState(false);

  if (!toolTrace || toolTrace.length === 0) return null;

  const total = toolTrace.length;
  const failures = toolTrace.filter(t => t.status === 'error' || Boolean(t.errorMsg)).length;

  const getToolMeta = (toolName: string) => {
    switch (toolName) {
      case 'search_web':
        return { label: 'Recherche Web (Brave)', icon: '🌐' };
      case 'search_news':
        return { label: 'Actualités Récentes', icon: '📰' };
      case 'open_url':
        return { label: 'Consultation de Page', icon: '📄' };
      case 'memo_lookup':
        return { label: 'Mémoire Cognitive', icon: '🧠' };
      case 'memo_store':
        return { label: 'Mémorisation Faits', icon: '💾' };
      case 'link_concepts':
        return { label: 'Association d\'Idées', icon: '🔗' };
      case 'create_note':
        return { label: 'Création de note', icon: '📝' };
      case 'search_notes':
        return { label: 'Recherche de notes', icon: '📚' };
      case 'create_event':
        return { label: 'Ajout Événement Agenda', icon: '📅' };
      case 'list_events':
        return { label: 'Consultation Agenda', icon: '🗓️' };
      case 'send_message':
        return { label: 'Messagerie', icon: '✉️' };
      case 'ask_user':
        return { label: 'Demande de Précision', icon: '❓' };
      case 'update_identity':
        return { label: 'Mise à jour Identité', icon: '🪪' };
      default:
        return { label: toolName, icon: '⚙️' };
    }
  };

  return (
    <div className="mt-3 pt-2 border-t border-gray-800/70">
      {/* Bouton de l'accordéon Réflexion replié par défaut */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#0B0F19]/90 hover:bg-[#111726] border border-gray-800 hover:border-gray-700 text-gray-300 hover:text-white transition group text-left cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Brain className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs font-semibold text-white">
            Réflexion
          </span>
          <span className="text-[11px] text-gray-400 font-normal">
            • {total} étape{total > 1 ? 's' : ''} de raisonnement (ReAct)
          </span>
          {failures > 0 ? (
            <span className="text-amber-400 text-[10px] font-medium px-1.5 py-0.2 rounded bg-amber-950/60 border border-amber-800/50">
              {failures} incident{failures > 1 ? 's' : ''} adapté{failures > 1 ? 's' : ''}
            </span>
          ) : (
            <span className="text-emerald-400 text-[10px] font-medium hidden sm:inline">
              ✓ Stratégie validée
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-gray-400 group-hover:text-emerald-400 text-xs">
          <span className="text-[10px] text-gray-400 hidden sm:inline">
            {isOpen ? 'Masquer' : 'Voir les détails'}
          </span>
          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </div>
      </button>

      {/* Contenu déroulant avec la décomposition ReAct pas à pas */}
      {isOpen && (
        <div className="mt-2 p-3 rounded-xl bg-[#070A11] border border-gray-800/80 space-y-3 animate-in fade-in duration-150">
          <div className="text-[10px] uppercase font-bold tracking-wider text-gray-500 flex items-center justify-between pb-1 border-b border-gray-800/60">
            <span className="flex items-center gap-1 text-emerald-400">
              <Workflow className="w-3 h-3" />
              Détails du raisonnement ReAct
            </span>
            <span className="text-gray-400 font-mono">
              {total} / 25 itérations max
            </span>
          </div>

          <div className="space-y-3">
            {toolTrace.map((trace, idx) => {
              const meta = getToolMeta(trace.tool);
              const isError = trace.status === 'error' || Boolean(trace.errorMsg);
              const traceUrl = typeof trace.args?.url === 'string' ? trace.args.url : '';
              const isUrl = trace.tool === 'open_url' && traceUrl;
              let hostname = '';
              if (isUrl) {
                try {
                  hostname = new URL(traceUrl).hostname.replace(/^www\./, '');
                } catch {
                  hostname = traceUrl;
                }
              }

              return (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border text-xs space-y-2 ${
                    isError
                      ? 'bg-rose-950/15 border-rose-900/40 text-rose-200'
                      : 'bg-[#0E131F] border-gray-800/90 text-gray-300'
                  }`}
                >
                  {/* En-tête de l'étape */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-gray-800 text-emerald-300 font-mono font-bold text-[10px]">
                        Étape #{trace.step || idx + 1}
                      </span>
                      <span>{meta.icon}</span>
                      <span className="font-semibold text-white">{meta.label}</span>
                      <span className="font-mono text-[10px] text-gray-500">({trace.tool})</span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {trace.durationMs !== undefined && (
                        <span className="text-[10px] font-mono text-gray-500">
                          {trace.durationMs}ms
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          isError
                            ? 'bg-rose-900/60 text-rose-200 border border-rose-700/60'
                            : 'bg-emerald-950/80 text-emerald-300 border border-emerald-800/60'
                        }`}
                      >
                        {isError ? (
                          <>
                            <XCircle className="w-2.5 h-2.5" />
                            <span>Incident adapté</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>Succès</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* 1. Pensée (Thought / Décomposition de la tâche) */}
                  {trace.thought && (
                    <div className="p-2 rounded-lg bg-black/40 border border-gray-800/70 text-[11px] text-gray-300 space-y-0.5">
                      <div className="flex items-center gap-1 text-amber-300/90 font-medium text-[10px]">
                        <Lightbulb className="w-3 h-3 text-amber-400" />
                        <span>Pensée & Décomposition</span>
                      </div>
                      <p className="text-gray-200 italic leading-relaxed">
                        {trace.thought}
                      </p>
                    </div>
                  )}

                  {/* 2. Action (Paramètres de l'outil) */}
                  {trace.args && (
                    <div className="text-[11px] text-gray-400 pl-2.5 border-l-2 border-emerald-500/50">
                      <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider block mb-0.5">
                        Action exécutée :
                      </span>
                      {trace.args.query && (
                        <div>
                          <span className="text-gray-500">Recherche : </span>
                          <span className="text-cyan-200 font-medium">« {trace.args.query} »</span>
                        </div>
                      )}
                      {isUrl && (
                        <div className="flex items-center gap-1 flex-wrap mt-0.5">
                          <span className="text-gray-500">Source : </span>
                          <a
                            href={trace.args.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 underline font-mono text-[11px] truncate max-w-[280px]"
                            title={trace.args.url}
                          >
                            <span>{hostname || trace.args.url}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </div>
                      )}
                      {trace.args.subject && (
                        <div>
                          <span className="text-gray-500">Sujet : </span>
                          <span className="text-emerald-300">{trace.args.subject}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 3. Observation (Résultats ou Incident) */}
                  <div className="space-y-1">
                    <span className="text-[10px] text-gray-500 uppercase font-bold tracking-wider flex items-center gap-1">
                      <Eye className="w-2.5 h-2.5 text-gray-400" />
                      Observation :
                    </span>
                    {isError && trace.errorMsg ? (
                      <div className="p-2 rounded bg-rose-950/40 border border-rose-800/40 text-[11px] text-rose-300 font-sans flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400 mt-0.5" />
                        <div>
                          <span className="font-semibold text-rose-200">Incident intercepté : </span>
                          <span>{trace.errorMsg}</span>
                        </div>
                      </div>
                    ) : (
                      <div className="text-[10px] font-mono text-gray-400 bg-black/40 px-2 py-1 rounded border border-gray-800/60 truncate">
                        {trace.observation || trace.resultSnippet || 'Données collectées avec succès.'}
                      </div>
                    )}
                  </div>

                  {/* 4. Stratégie & Adaptation (Réflexion de suite) */}
                  {trace.strategy && (
                    <div className="p-1.5 rounded bg-[#131926]/60 border border-gray-800/60 text-[11px] text-purple-200 flex items-start gap-1.5">
                      <Compass className="w-3 h-3 text-purple-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="font-medium text-purple-300 text-[10px] block">
                          Adaptation de la stratégie :
                        </span>
                        <p className="text-gray-300 text-[10px] leading-tight mt-0.5">
                          {trace.strategy}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface AgentActionApprovalProps {
  action: PendingAgentAction;
  onDecision: (actionId: string, decision: 'approve' | 'reject') => Promise<void>;
}

const AgentActionApproval: React.FC<AgentActionApprovalProps> = ({ action, onDecision }) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);

  const handleDecision = async (nextDecision: 'approve' | 'reject') => {
    if (isProcessing || decision) return;
    setIsProcessing(true);
    setDecision(nextDecision);
    try {
      await onDecision(action.id, nextDecision);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="mt-3 pt-3 border-t border-amber-500/30">
      <div className="rounded-xl bg-amber-950/30 border border-amber-500/40 p-3">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-amber-200">Confirmation nécessaire</p>
            <p className="text-[11px] text-amber-100/80 mt-1 break-words">{action.summary}</p>
            <p className="text-[10px] text-gray-500 mt-1">Cette demande expire dans quelques minutes.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-3">
          <button
            type="button"
            disabled={isProcessing || Boolean(decision)}
            onClick={() => void handleDecision('approve')}
            className="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition"
          >
            {decision === 'approve' && isProcessing ? 'Approbation...' : 'Approuver'}
          </button>
          <button
            type="button"
            disabled={isProcessing || Boolean(decision)}
            onClick={() => void handleDecision('reject')}
            className="flex-1 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-rose-900/70 border border-gray-700 disabled:opacity-50 text-gray-200 text-xs font-semibold transition"
          >
            {decision === 'reject' && isProcessing ? 'Refus...' : 'Refuser'}
          </button>
        </div>
      </div>
    </div>
  );
};

export interface AdminMenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  badgeDot?: boolean;
  badgeTitle?: string;
}

interface ChatTabProps {
  messages: ChatMessage[];
  isThinking: boolean;
  thinkingStatus?: string;
  onSendMessage: (text: string) => void;
  onClearMessages: () => void;
  onAdjustWeight: (sujet: string, delta: number) => void;
  soundEnabled: boolean;
  ttsVoice?: TtsVoiceName;
  preferLocalSpeech?: boolean;
  activeSession: string;
  prefilledText?: string;
  onClearPrefill?: () => void;
  onOpenActions?: () => void;
  isAdmin?: boolean;
  threads?: ChatThread[];
  activeThreadId?: string | null;
  onSelectThread?: (threadId: string) => void;
  onNewThread?: () => void;
  onDeleteThread?: (threadId: string) => void;
  onRenameThread?: (threadId: string, newTitle: string) => void;
  onMessageAnimationComplete?: (id: string) => void;
  onAgentActionDecision?: (actionId: string, decision: 'approve' | 'reject') => Promise<void>;
  onRegenerateMessage?: (text: string) => void;
  onOpenTools?: () => void;
  onOpenLibrary?: () => void;
  onOpenAttach?: () => void;
  onOpenAdminDrawer?: () => void;
  isAdminDrawerOpen?: boolean;
  onCloseAdminDrawer?: () => void;
  adminMenuItems?: AdminMenuItem[];
  showLocalMoveIn?: boolean;
  localMoveInProgress?: LocalResourceDownloadProgress | null;
  onAuthorizeLocalMoveIn?: () => void;
  onLaterLocalMoveIn?: () => void;
  onLearnMoreLocalMoveIn?: () => void;
}

export const ChatTab: React.FC<ChatTabProps> = ({
  messages,
  isThinking,
  thinkingStatus,
  onSendMessage,
  onClearMessages,
  onAdjustWeight,
  soundEnabled,
  ttsVoice = DEFAULT_TTS_VOICE,
  preferLocalSpeech = false,
  activeSession,
  prefilledText,
  onClearPrefill,
  onOpenActions,
  isAdmin = false,
  threads = [],
  activeThreadId = null,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onMessageAnimationComplete,
  onAgentActionDecision,
  onRegenerateMessage,
  onOpenTools,
  onOpenLibrary,
  onOpenAttach,
  onOpenAdminDrawer,
  isAdminDrawerOpen = false,
  onCloseAdminDrawer,
  adminMenuItems = [],
  showLocalMoveIn = false,
  localMoveInProgress = null,
  onAuthorizeLocalMoveIn,
  onLaterLocalMoveIn,
  onLearnMoreLocalMoveIn,
}) => {
  const [inputText, setInputText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [feedbackVotes, setFeedbackVotes] = useState<Record<string, FeedbackRating>>(() =>
    loadLocalFeedbackVotes()
  );
  const [feedbackBannerId, setFeedbackBannerId] = useState<string | null>(null);
  const [pendingDownvoteId, setPendingDownvoteId] = useState<string | null>(null);
  const [downvoteComment, setDownvoteComment] = useState('');
  const [submittingFeedbackId, setSubmittingFeedbackId] = useState<string | null>(null);
  const [downloadingArtifact, setDownloadingArtifact] = useState<'zip' | 'markdown' | null>(null);
  const [artifactDownloadStatus, setArtifactDownloadStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [ttsState, setTtsState] = useState<TtsPlaybackState>(() => getTtsPlaybackState());
  const editInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const handleDownloadAdminArtifact = async (kind: 'zip' | 'markdown') => {
    if (!isAdmin || downloadingArtifact) return;
    setDownloadingArtifact(kind);
    setArtifactDownloadStatus(null);
    try {
      const blob =
        kind === 'zip'
          ? await apiService.downloadAdminArtifactZip()
          : await apiService.downloadAdminArtifactMarkdown();
      const filename =
        kind === 'zip' ? 'kaderbot_projet_complet.zip' : 'kaderbot_code_source_complet.md';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setArtifactDownloadStatus({
        type: 'success',
        message: `${filename} téléchargé.`,
      });
    } catch (err: any) {
      setArtifactDownloadStatus({
        type: 'error',
        message: err?.message || 'Échec du téléchargement.',
      });
    } finally {
      setDownloadingArtifact(null);
    }
  };

  const findPrecedingUserPrompt = (assistantIndex: number): string => {
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      if (messages[i]?.author === 'Toi' && messages[i]?.text) {
        return messages[i].text;
      }
    }
    return '';
  };

  const handleSendFeedback = async (
    msg: ChatMessage,
    msgIdx: number,
    rating: FeedbackRating,
    comment?: string
  ) => {
    if (feedbackVotes[msg.id] || submittingFeedbackId === msg.id) return;

    setSubmittingFeedbackId(msg.id);
    if (isAdmin && msg.meta?.sujet) {
      onAdjustWeight(msg.meta.sujet, rating === 'up' ? 0.1 : -0.15);
    }

    const userPrompt = findPrecedingUserPrompt(msgIdx);
    const modelLabel = msg.meta?.model || msg.meta?.source || '';

    setFeedbackVotes(prev => ({ ...prev, [msg.id]: rating }));
    saveLocalFeedbackVote(msg.id, rating);
    setPendingDownvoteId(null);
    setDownvoteComment('');
    setFeedbackBannerId(msg.id);
    setTimeout(() => {
      setFeedbackBannerId(prev => (prev === msg.id ? null : prev));
    }, 2600);

    try {
      await submitUserFeedback({
        rating,
        comment,
        userPrompt,
        assistantResponse: msg.text || '',
        messageId: msg.id,
        model: modelLabel,
      });
    } catch {
      // Sauvegarde locale déjà effectuée pour l'UI
    } finally {
      setSubmittingFeedbackId(prev => (prev === msg.id ? null : prev));
    }
  };

  // Sync prefilledText when passed from Action menu or chips
  useEffect(() => {
    if (prefilledText !== undefined && prefilledText !== '') {
      setInputText(prefilledText);
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const len = prefilledText.length;
          inputRef.current.setSelectionRange(len, len);
        }
      }, 50);
      onClearPrefill?.();
    }
  }, [prefilledText, onClearPrefill]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({
        top: scrollContainerRef.current.scrollHeight,
        behavior: 'auto',
      });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [messages, isThinking]);

  // La zone de message grandit avec le texte sans dépasser une hauteur confortable sur mobile.
  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 128)}px`;
  }, [inputText]);

  // Auto-focus rename field when editing a thread title
  useEffect(() => {
    if (editingThreadId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingThreadId]);

  const handleSaveRename = (threadId: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameThread?.(threadId, trimmed);
    }
    setEditingThreadId(null);
  };

  // Voice Speech Recognition
  const handleToggleVoice = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("La reconnaissance vocale n'est pas supportée sur ce navigateur.");
      return;
    }

    if (isRecording) {
      setIsRecording(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognition.lang = 'fr-FR';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => setIsRecording(true);
      recognition.onend = () => setIsRecording(false);
      recognition.onerror = () => setIsRecording(false);

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        setInputText(prev => (prev ? `${prev} ${transcript}` : transcript));
      };

      recognition.start();
    } catch (e) {
      console.error(e);
      setIsRecording(false);
    }
  };

  useEffect(() => {
    return subscribeTtsPlayback(setTtsState);
  }, []);

  // Synthèse vocale neuronale (Gemini TTS) avec arrêt au second clic
  const handleToggleSpeak = (msgId: string, text: string) => {
    if (ttsState.messageId === msgId && ttsState.status !== 'idle') {
      stopTtsSpeech();
      return;
    }
    void playTtsSpeech({
      messageId: msgId,
      text,
      voice: ttsVoice,
      allowFallback: true,
      preferLocalOnly: preferLocalSpeech,
    });
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const sendCurrentMessage = () => {
    const trimmed = inputText.trim();
    if (!trimmed || isThinking) return;
    onSendMessage(trimmed);
    setInputText('');
  };

  const handleRegenerate = () => {
    if (isThinking) return;
    const lastUserMessage = [...messages].reverse().find(message => message.author === 'Toi');
    if (lastUserMessage?.text?.trim()) {
      if (onRegenerateMessage) {
        onRegenerateMessage(lastUserMessage.text.trim());
      } else {
        onSendMessage(lastUserMessage.text.trim());
      }
    }
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendCurrentMessage();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Entrée seule = retour à la ligne. Ctrl/Cmd + Entrée = envoi rapide.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      sendCurrentMessage();
    }
  };

  const handleScrollUnits = (direction: 'up' | 'down') => {
    if (scrollContainerRef.current) {
      const amount = direction === 'up' ? -250 : 250;
      scrollContainerRef.current.scrollBy({ top: amount, behavior: 'smooth' });
    }
  };

  const quickPills = isAdmin
    ? [
        { label: 'C’est quoi...', text: "c'est quoi " },
        { label: 'Pourquoi...', text: 'pourquoi ' },
        { label: 'Retenir un fait', text: 'retiens: ' },
        { label: 'Règle tous les...', text: 'retiens: tous les ' },
        { label: 'Lier concepts', text: 'lie: ' },
        { label: 'Générer idées', text: 'idees 5: ' },
        { label: 'Traduire', text: 'traduis en anglais: ' },
        { label: 'Lister mémoire', text: 'lister: memoire' },
      ]
    : [
        { label: 'Poser une question', text: 'Je voudrais savoir ' },
        { label: 'Explique-moi', text: 'Explique-moi ' },
        { label: 'Créer une note', text: 'Crée une note : ' },
        { label: 'Aide-moi à rédiger', text: 'Aide-moi à rédiger ' },
        { label: 'Recherche une information', text: 'Recherche une information sur ' },
      ];

  const activeThread = (threads || []).find(t => t.id === activeThreadId);
  const hasMessages = messages.length > 0;
  const hasActiveConversation = hasMessages || Boolean(activeThreadId);

  const formatThreadDate = (isoStr: string) => {
    try {
      const d = new Date(isoStr);
      const now = new Date();
      const isToday = d.toDateString() === now.toDateString();
      if (isToday) {
        return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      }
      const yesterday = new Date(now);
      yesterday.setDate(now.getDate() - 1);
      if (d.toDateString() === yesterday.toDateString()) {
        return 'Hier';
      }
      return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
    } catch {
      return '';
    }
  };

  const filteredThreads = searchRecords(
    (threads || []).map(thread => ({
      ...thread,
      id: thread.id,
      title: thread.title || '',
      text: thread.messages.map(message => message.text).join('\n'),
    })),
    searchQuery,
    { fields: ['title', 'text'] }
  );

  return (
    <div className={`flex-1 flex flex-col h-full min-h-0 relative overflow-hidden bg-[#050508] ${isAdmin ? 'cyber-bg' : 'public-bg'}`}>
      {/* Header : Badges et boutons 100% flottants avec ombrage doux sans bandeau plaqué */}
      <div className="shrink-0 flex-shrink-0 px-3.5 sm:px-6 pt-3.5 pb-1 bg-transparent flex items-center justify-between gap-2.5 z-20 pointer-events-none">
        <div className="flex items-center gap-2.5 min-w-0 pointer-events-auto">
          {/* Bouton Hamburger flottant */}
          <button
            onClick={() => setIsHistoryOpen(true)}
            className="p-2.5 rounded-2xl bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-gray-300 hover:text-emerald-300 shadow-lg shadow-black/40 backdrop-blur-md transition-all active:scale-95 shrink-0"
            title="Ouvrir l'historique des discussions"
          >
            <Menu className="w-4 h-4" />
          </button>

          {/* Badge Session cognitive flottant */}
          <div className="inline-flex items-center gap-2 min-w-0 px-3.5 py-2 rounded-2xl bg-[#121622]/85 border border-gray-800/80 text-[11px] sm:text-xs text-gray-300 font-mono shadow-lg shadow-black/40 backdrop-blur-md">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="truncate">Session cognitive : {activeSession === 'defaut' ? 'défaut' : activeSession}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
          {isAdmin && onOpenAdminDrawer && (
            <button
              type="button"
              onClick={onOpenAdminDrawer}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-gray-200 hover:text-emerald-300 text-xs font-semibold shadow-lg shadow-black/40 backdrop-blur-md transition-all active:scale-95 shrink-0"
              title="Ouvrir l'espace admin"
              aria-label="Ouvrir l'espace admin"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Admin</span>
            </button>
          )}

          {/* Bouton + (Nouveau Chat) flottant : caché lorsqu'il n'y a pas encore de conversation active */}
          {hasActiveConversation && (
            <button
              onClick={onNewThread || onClearMessages}
              className="p-2.5 rounded-2xl bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-gray-300 hover:text-emerald-300 shadow-lg shadow-black/40 backdrop-blur-md transition-all active:scale-95 shrink-0"
              title="Démarrer une nouvelle discussion"
              aria-label="Nouvelle discussion"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Slide-over History Drawer (ChatGPT style side panel) */}
      {isHistoryOpen && (
        <div className="absolute inset-0 z-50 flex">
          {/* Backdrop overlay */}
          <div
            onClick={() => setIsHistoryOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
          />

          {/* Drawer content panel */}
          <div className="relative w-full max-w-[300px] sm:max-w-xs bg-[#090B10] border-r border-gray-800 flex flex-col h-full shadow-2xl z-10 animate-in slide-in-from-left duration-200">
            {/* Drawer Header */}
            <div className="p-3.5 border-b border-gray-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                <History className="w-4 h-4 text-emerald-400" />
                <span>Discussions ({threads?.length || 0})</span>
              </div>
              <button
                onClick={() => setIsHistoryOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* "Bibliothèque" et "Atelier Texte" */}
            {(onOpenLibrary || onOpenTools) && (
              <div className="p-3 border-b border-gray-800/80 space-y-2">
                {onOpenLibrary && (
                  <button
                    onClick={() => {
                      setIsHistoryOpen(false);
                      onOpenLibrary();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-gray-200 font-bold text-xs transition active:scale-98"
                  >
                    <Library className="w-4 h-4 text-emerald-400" />
                    <span>Bibliothèque</span>
                  </button>
                )}
                {onOpenTools && (
                  <button
                    onClick={() => {
                      setIsHistoryOpen(false);
                      onOpenTools();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-gray-200 font-bold text-xs transition active:scale-98"
                  >
                    <Wrench className="w-4 h-4 text-emerald-400" />
                    <span>Atelier Texte</span>
                  </button>
                )}
              </div>
            )}

            {/* "+ Nouvelle discussion" Button (ChatGPT style) */}
            <div className="p-3 border-b border-gray-800/80">
              <button
                onClick={() => {
                  onNewThread?.();
                  setIsHistoryOpen(false);
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-md shadow-emerald-950/40 transition active:scale-98"
              >
                <Plus className="w-4 h-4" />
                <span>Nouvelle discussion</span>
              </button>
            </div>

            {/* Search Input Bar (Feature 2) */}
            <div className="px-3 py-2 border-b border-gray-800/80 bg-[#07090F]/70">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Rechercher une discussion..."
                  className="w-full bg-[#121622] border border-gray-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/50 transition shadow-inner"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 text-gray-500 hover:text-white"
                    title="Effacer la recherche"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Threads List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5 overscroll-contain">
              {(!threads || threads.length === 0) ? (
                <div className="py-12 text-center text-gray-500 text-xs px-4">
                  <MessageSquare className="w-8 h-8 text-gray-700 mx-auto mb-2 opacity-50" />
                  <p className="font-semibold text-gray-400">Aucune discussion</p>
                  <p className="mt-1 text-[11px] text-gray-500">
                    Posez votre première question pour sauvegarder automatiquement ce fil !
                  </p>
                </div>
              ) : filteredThreads.length === 0 ? (
                <div className="py-10 text-center text-gray-500 text-xs px-4">
                  <Search className="w-7 h-7 text-gray-700 mx-auto mb-2 opacity-60" />
                  <p className="font-semibold text-gray-400">Aucun résultat trouvé</p>
                  <p className="mt-1 text-[11px] text-gray-500">
                    Aucune discussion ne correspond à « {searchQuery} »
                  </p>
                </div>
              ) : (
                filteredThreads.map(thread => {
                  const isActive = thread.id === activeThreadId;
                  const isEditing = editingThreadId === thread.id;
                  const dateStr = formatThreadDate(thread.updatedAt || thread.createdAt);
                  return (
                    <div
                      key={thread.id}
                      onClick={() => {
                        if (isEditing) return;
                        onSelectThread?.(thread.id);
                        setIsHistoryOpen(false);
                      }}
                      className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl transition border text-left ${
                        isActive
                          ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200 shadow-sm'
                          : 'bg-gray-900/60 hover:bg-gray-800/90 border-gray-800/80 text-gray-300 hover:text-white'
                      }`}
                    >
                      {isEditing ? (
                        <div
                          onClick={e => e.stopPropagation()}
                          className="flex items-center gap-1.5 w-full"
                        >
                          <input
                            ref={editInputRef}
                            type="text"
                            value={editingTitle}
                            onChange={e => setEditingTitle(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') handleSaveRename(thread.id);
                              if (e.key === 'Escape') setEditingThreadId(null);
                            }}
                            className="flex-1 bg-[#161B26] border border-emerald-500/60 rounded-md px-2 py-1 text-xs text-white focus:outline-none"
                            placeholder="Nouveau titre..."
                          />
                          <button
                            onClick={() => handleSaveRename(thread.id)}
                            className="p-1.5 rounded-md bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 transition"
                            title="Valider le renommage"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingThreadId(null)}
                            className="p-1.5 rounded-md hover:bg-gray-800 text-gray-400 transition"
                            title="Annuler"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="min-w-0 flex-1 cursor-pointer">
                            <div className="flex items-center gap-1.5">
                              <MessageSquare
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  isActive ? 'text-emerald-400' : 'text-gray-500 group-hover:text-gray-300'
                                }`}
                              />
                              <p className="text-xs font-semibold truncate leading-tight">
                                {thread.title}
                              </p>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5 text-[10px] text-gray-500">
                              <Clock className="w-2.5 h-2.5 text-gray-600" />
                              <span>{dateStr}</span>
                              <span>·</span>
                              <span>
                                {thread.messages.filter(m => m.author === 'Toi').length} msg
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {confirmingDeleteId === thread.id ? (
                              <div
                                onClick={e => e.stopPropagation()}
                                className="flex items-center gap-1 bg-rose-950/80 border border-rose-700/60 px-2 py-0.5 rounded-lg text-[11px] text-rose-200"
                              >
                                <span>Supprimer ?</span>
                                <button
                                  onClick={() => {
                                    onDeleteThread?.(thread.id);
                                    setConfirmingDeleteId(null);
                                  }}
                                  className="p-1 hover:bg-rose-600/50 rounded text-rose-100 font-bold transition"
                                  title="Confirmer la suppression"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setConfirmingDeleteId(null)}
                                  className="p-1 hover:bg-gray-800 rounded text-gray-400 transition"
                                  title="Annuler"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                {/* Rename button (Feature 1 - icône de crayon) */}
                                <button
                                  onClick={e => {
                                    e.stopPropagation();
                                    setEditingThreadId(thread.id);
                                    setEditingTitle(thread.title);
                                  }}
                                  className="opacity-60 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-gray-700/80 hover:text-cyan-300 text-gray-400 transition active:scale-90"
                                  title="Modifier le titre de la discussion"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>

                                {/* Trash can delete button (Requirement 5) */}
                                <button
                                  onClick={e => {
                                    e.stopPropagation();
                                    setConfirmingDeleteId(thread.id);
                                  }}
                                  className="opacity-60 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-rose-950/60 hover:text-rose-400 text-gray-500 transition active:scale-90"
                                  title="Supprimer la discussion"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Espace Admin Drawer (droite, Admin uniquement) */}
      {isAdmin && isAdminDrawerOpen && (
        <div className="absolute inset-0 z-50 flex justify-end">
          <div
            onClick={() => onCloseAdminDrawer?.()}
            className="absolute inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
          />
          <div className="relative w-full max-w-[300px] sm:max-w-xs bg-[#090B10] border-l border-gray-800 flex flex-col h-full shadow-2xl z-10 animate-in slide-in-from-right duration-200">
            <div className="p-3.5 border-b border-gray-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Espace admin</span>
              </div>
              <button
                type="button"
                onClick={() => onCloseAdminDrawer?.()}
                className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 overscroll-contain">
              {(adminMenuItems || []).map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-gray-900/70 hover:bg-gray-800/90 border border-gray-800/80 hover:border-emerald-500/40 text-gray-200 hover:text-white text-xs font-semibold transition active:scale-[0.98] text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-emerald-400 shrink-0">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.badgeDot && (
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 shadow-[0_0_8px_rgba(244,63,94,0.85)] animate-pulse"
                      title={item.badgeTitle || 'Modification non synchronisée avec Supabase'}
                      aria-label={item.badgeTitle || 'Modification non synchronisée avec Supabase'}
                    />
                  )}
                </button>
              ))}

              <div className="pt-3 mt-3 border-t border-gray-800/80 space-y-2">
                <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                  Téléchargement fichiers
                </p>
                <button
                  type="button"
                  disabled={downloadingArtifact !== null}
                  onClick={() => void handleDownloadAdminArtifact('zip')}
                  className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-indigo-950/40 hover:bg-indigo-900/50 disabled:opacity-50 border border-indigo-500/30 hover:border-indigo-400/50 text-indigo-100 text-xs font-semibold transition active:scale-[0.98] text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {downloadingArtifact === 'zip' ? (
                      <Loader2 className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 text-indigo-300 shrink-0" />
                    )}
                    <span className="truncate">
                      {downloadingArtifact === 'zip' ? 'Génération ZIP...' : 'Projet complet (.ZIP)'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={downloadingArtifact !== null}
                  onClick={() => void handleDownloadAdminArtifact('markdown')}
                  className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-950/40 hover:bg-emerald-900/50 disabled:opacity-50 border border-emerald-500/30 hover:border-emerald-400/50 text-emerald-100 text-xs font-semibold transition active:scale-[0.98] text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {downloadingArtifact === 'markdown' ? (
                      <Loader2 className="w-4 h-4 text-emerald-300 animate-spin shrink-0" />
                    ) : (
                      <FileCode className="w-4 h-4 text-emerald-300 shrink-0" />
                    )}
                    <span className="truncate">
                      {downloadingArtifact === 'markdown'
                        ? 'Génération Markdown...'
                        : 'Code source complet (.MD)'}
                    </span>
                  </div>
                </button>

                {artifactDownloadStatus && (
                  <p
                    className={`px-2 py-1.5 rounded-lg text-[11px] leading-snug border ${
                      artifactDownloadStatus.type === 'success'
                        ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-950/50 border-rose-500/30 text-rose-300'
                    }`}
                  >
                    {artifactDownloadStatus.message}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Messages Scroll Area - Only this container scrolls */}
      <div
        ref={scrollContainerRef}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 overflow-y-auto min-h-0 px-4 py-4 sm:px-6 sm:py-6 overscroll-contain [overflow-anchor:none]"
      >
        <div className="max-w-4xl mx-auto w-full min-h-full flex flex-col">
          {!hasMessages ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 pb-10 sm:pb-16">
              <div className="relative mb-6">
                <div className="absolute inset-0 rounded-full bg-emerald-500/20 blur-2xl animate-pulse-glow" />
                <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full border-2 border-emerald-400/70 bg-[#0E131F] flex items-center justify-center shadow-[0_0_35px_rgba(16,163,127,0.28)]">
                  <Brain className="w-10 h-10 sm:w-12 sm:h-12 text-emerald-400 animate-pulse" strokeWidth={1.5} />
                </div>
              </div>
              <h1 className="max-w-xl text-xl sm:text-2xl md:text-3xl font-semibold tracking-tight text-gray-100 leading-tight">
                {isAdmin
                  ? 'Bonjour, bienvenue administrateur'
                  : 'Bonjour, que souhaites-tu faire aujourd’hui avec XHYBRIS Nova ?'}
              </h1>
              <p className="mt-3 text-xs sm:text-sm text-gray-500">Ton assistant personnel, prêt à t’aider.</p>
            </div>
          ) : (
          <>
          {/* Message bubbles */}
          <div className="space-y-4 sm:space-y-6">
          {messages.map((msg, idx) => {
            const isUser = msg.author === 'Toi';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} group transition-all`}
              >
                {!isAdmin && !isUser && <PublicReflectionTimeline toolTrace={msg.meta?.toolTrace} />}
                {/* Author name & source badge */}
                <div
                  className={`flex items-center gap-2 mb-1 px-1 text-[11px] font-semibold ${
                    isUser ? 'text-gray-400' : 'text-emerald-400'
                  }`}
                >
                  <span>{isUser ? 'TOI' : 'XHYBRIS Nova'}</span>
                  {isAdmin && !isUser && msg.meta?.source && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-gray-800 text-gray-400 border border-gray-700/60">
                      {msg.meta.source === 'groq-agent'
                        ? '🤖 Agent Groq'
                        : msg.meta.source === 'openrouter-agent'
                        ? '🤖 Agent OpenRouter'
                        : msg.meta.source === 'groq-chat'
                        ? '⚡ Groq Chat'
                        : msg.meta.source === 'deduction'
                        ? '⛓️ Déduction logique'
                        : msg.meta.source === 'local_memoire'
                        ? '🧠 Mémoire interne'
                        : msg.meta.source === 'regle'
                        ? '📐 Règle universelle'
                        : msg.meta.source === 'gemini'
                        ? '✨ Gemini 3.8'
                        : msg.meta.source === 'groq'
                        ? '⚡ Groq'
                        : msg.meta.source === 'openrouter'
                        ? '🦙 Llama (OpenRouter)'
                        : 'Système'}
                    </span>
                  )}
                  {isAdmin && !isUser && msg.meta?.isFallback && (
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-950/70 text-amber-300 border border-amber-500/40 cursor-help"
                      title={msg.meta.fallbackReason || 'Mode dégradé sans recherche'}
                    >
                      ⚠️ Mode dégradé (sans recherche)
                    </span>
                  )}
                  <span className="text-gray-600 text-[10px]">{msg.timestamp}</span>
                </div>

                {/* Message presentation: User Bubble vs Bot Free Flow (DeepSeek style) */}
                {isUser ? (
                  /* Utilisateur : Bulle alignée à droite, max-w-[85%], bg-[#1E2028], rounded-2xl, bordure */
                  <div className={`relative max-w-[85%] rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 ${isAdmin ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'} leading-relaxed shadow-lg bg-[#1E2028] text-white border border-gray-700/60 rounded-tr-sm`}>
                    <div className="whitespace-pre-wrap break-words">{msg.text || ''}</div>
                    <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                      <button
                        onClick={() => handleCopy(msg.id, msg.text || '')}
                        className="p-1 rounded bg-gray-800/80 hover:bg-gray-700 text-gray-400 hover:text-white text-[10px]"
                        title="Copier le texte"
                      >
                        {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      </button>
                    </div>
                  </div>
                ) : (
                  /* Bot : Style DeepSeek - aucun fond, aucune bordure, aucun padding de boîte, avec fondu doux */
                  <div className={`relative w-full max-w-none bg-transparent px-0 py-2 ${isAdmin ? 'text-xs sm:text-sm' : 'text-base sm:text-[17px]'} leading-7 text-gray-100 animate-in fade-in duration-500 animate-fade-in public-markdown`}>
                    {/* Main text with Markdown & KaTeX LaTeX math */}
                    <div className="text-gray-100 break-words">
                      <MarkdownErrorBoundary rawText={msg.text || ''}>
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm, remarkMath]}
                          rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
                          components={markdownComponents}
                        >
                          {formatMarkdownMath((msg.text && msg.text.trim()) || '')}
                        </ReactMarkdown>
                      </MarkdownErrorBoundary>
                    </div>

                    {/* Traces d'exécution de l'agent repliées par défaut sous forme d'accordéon propre */}
                    {isAdmin && !isUser && msg.meta?.toolTrace && msg.meta.toolTrace.length > 0 && (
                      <AgentTraceAccordion toolTrace={msg.meta.toolTrace} />
                    )}

                    {/* Demande de confirmation interactive pour les actions sensibles (ex: update_identity) */}
                    {!isUser && msg.meta?.pendingAction && onAgentActionDecision && (
                      <AgentActionApproval
                        action={msg.meta.pendingAction}
                        onDecision={onAgentActionDecision}
                      />
                    )}

                    {/* Deductive chain visual crumb if applicable */}
                    {isAdmin && !isUser && msg.meta?.chemin && msg.meta.chemin.length > 1 && (
                      <div className="mt-2.5 pt-2 border-t border-gray-800/80 flex items-center gap-1.5 flex-wrap text-[11px] text-cyan-300 font-mono">
                        <span className="text-gray-500">Chaîne cognitive :</span>
                        {msg.meta.chemin.map((step, idx) => (
                          <React.Fragment key={idx}>
                            <span className="bg-cyan-950/50 px-1.5 py-0.5 rounded border border-cyan-800/30">
                              {step}
                            </span>
                            {idx < msg.meta!.chemin!.length - 1 && <span className="text-gray-600">→</span>}
                          </React.Fragment>
                        ))}
                      </div>
                    )}

                    {/* Interactive Cognitive Feedback buttons (Admin Only - Just like Python script!) */}
                    {isAdmin && !isUser && msg.meta?.sujet && (
                      <div className="mt-3 pt-2.5 border-t border-gray-800/80 flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] text-gray-400">
                          Ce fait sur <span className="text-emerald-400 font-mono font-bold">{msg.meta.sujet}</span> est-il exact ?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => onAdjustWeight(msg.meta!.sujet!, 0.1)}
                            className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium transition active:scale-95"
                            title="Renforcer le poids de confiance (+0.1)"
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span>Exact (+0.1)</span>
                          </button>
                          <button
                            onClick={() => onAdjustWeight(msg.meta!.sujet!, -0.15)}
                            className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-500/30 text-rose-300 text-[11px] font-medium transition active:scale-95"
                            title="Baisser le poids de confiance (-0.15)"
                          >
                            <ThumbsDown className="w-3 h-3" />
                            <span>Inexact (-0.15)</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Barre d’outils discrète sous la réponse : audio, copie, feedback et régénération. */}
                    <div
                      className={`mt-2 flex items-center gap-1 text-gray-500 transition-opacity ${
                        feedbackVotes[msg.id] || pendingDownvoteId === msg.id
                          ? 'opacity-100'
                          : 'opacity-65 hover:opacity-100'
                      } ${isAdmin ? 'hidden' : ''}`}
                    >
                      <button
                        onClick={() => handleCopy(msg.id, msg.text || '')}
                        className="p-1.5 rounded-lg hover:bg-gray-800 text-gray-400 hover:text-white transition"
                        title="Copier le texte"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSpeak(msg.id, msg.text || '')}
                        className={`p-1.5 rounded-lg transition ${
                          ttsState.messageId === msg.id && ttsState.status === 'playing'
                            ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/40'
                            : ttsState.messageId === msg.id && ttsState.status === 'loading'
                            ? 'bg-cyan-950/70 text-cyan-300 border border-cyan-500/30'
                            : 'hover:bg-gray-800 text-gray-400 hover:text-white'
                        }`}
                        title={
                          ttsState.messageId === msg.id && ttsState.status === 'playing'
                            ? 'Arrêter la lecture'
                            : ttsState.messageId === msg.id && ttsState.status === 'loading'
                            ? 'Génération vocale...'
                            : 'Lire à haute voix'
                        }
                      >
                        {ttsState.messageId === msg.id && ttsState.status === 'loading' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : ttsState.messageId === msg.id && ttsState.status === 'playing' ? (
                          <Square className="w-3.5 h-3.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                        onClick={() => void handleSendFeedback(msg, idx, 'up')}
                        className={`p-1.5 rounded-lg transition ${
                          feedbackVotes[msg.id] === 'up'
                            ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/40'
                            : 'hover:bg-emerald-950/60 text-gray-400 hover:text-emerald-300 disabled:opacity-35'
                        }`}
                        title="Réponse utile"
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                        onClick={() => {
                          if (pendingDownvoteId === msg.id) {
                            setPendingDownvoteId(null);
                            setDownvoteComment('');
                          } else {
                            setPendingDownvoteId(msg.id);
                            setDownvoteComment('');
                          }
                        }}
                        className={`p-1.5 rounded-lg transition ${
                          feedbackVotes[msg.id] === 'down' || pendingDownvoteId === msg.id
                            ? 'bg-rose-950/80 text-rose-400 border border-rose-500/40'
                            : 'hover:bg-rose-950/60 text-gray-400 hover:text-rose-300 disabled:opacity-35'
                        }`}
                        title="Réponse à améliorer"
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                      </button>
                      {msg.id === [...messages].reverse().find(message => message.author !== 'Toi')?.id && (
                        <button
                          onClick={handleRegenerate}
                          disabled={isThinking}
                          className="p-1.5 rounded-lg hover:bg-gray-800 disabled:opacity-40 text-gray-400 hover:text-white transition"
                          title="Régénérer cette réponse"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {feedbackBannerId === msg.id && (
                        <span className="ml-1.5 text-[11px] text-emerald-400 font-medium animate-in fade-in duration-150">
                          Merci pour ton retour !
                        </span>
                      )}
                    </div>
                    {isAdmin && (
                      <div className="mt-2 flex items-center gap-2 text-gray-500 opacity-75 hover:opacity-100 transition-opacity flex-wrap">
                        <button
                          onClick={() => handleCopy(msg.id, msg.text || '')}
                          className="px-2 py-1 rounded bg-gray-900/80 hover:bg-gray-800 border border-gray-800 text-gray-400 hover:text-white text-[11px] flex items-center gap-1.5 transition"
                          title="Copier le texte"
                        >
                          {copiedId === msg.id ? <><Check className="w-3 h-3 text-emerald-400" /><span className="text-emerald-400">Copié</span></> : <><Copy className="w-3 h-3" /><span>Copier</span></>}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSpeak(msg.id, msg.text || '')}
                          className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 transition ${
                            ttsState.messageId === msg.id && ttsState.status === 'playing'
                              ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
                              : ttsState.messageId === msg.id && ttsState.status === 'loading'
                              ? 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300'
                              : 'bg-gray-900/80 hover:bg-gray-800 border-gray-800 text-gray-400 hover:text-white'
                          }`}
                          title={
                            ttsState.messageId === msg.id && ttsState.status === 'playing'
                              ? 'Arrêter la lecture'
                              : ttsState.messageId === msg.id && ttsState.status === 'loading'
                              ? 'Génération vocale...'
                              : 'Lire à haute voix'
                          }
                        >
                          {ttsState.messageId === msg.id && ttsState.status === 'loading' ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Audio...</span>
                            </>
                          ) : ttsState.messageId === msg.id && ttsState.status === 'playing' ? (
                            <>
                              <Square className="w-3 h-3 fill-current" />
                              <span>Arrêter</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" />
                              <span>Écouter</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                          onClick={() => void handleSendFeedback(msg, idx, 'up')}
                          className={`p-1.5 rounded border transition ${
                            feedbackVotes[msg.id] === 'up'
                              ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-400'
                              : 'bg-gray-900/80 hover:bg-emerald-950/60 border-gray-800 text-gray-400 hover:text-emerald-300 disabled:opacity-35'
                          }`}
                          title="Enregistrer un feedback positif"
                        >
                          <ThumbsUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                          onClick={() => {
                            if (pendingDownvoteId === msg.id) {
                              setPendingDownvoteId(null);
                              setDownvoteComment('');
                            } else {
                              setPendingDownvoteId(msg.id);
                              setDownvoteComment('');
                            }
                          }}
                          className={`p-1.5 rounded border transition ${
                            feedbackVotes[msg.id] === 'down' || pendingDownvoteId === msg.id
                              ? 'bg-rose-950/80 border-rose-500/40 text-rose-400'
                              : 'bg-gray-900/80 hover:bg-rose-950/60 border-gray-800 text-gray-400 hover:text-rose-300 disabled:opacity-35'
                          }`}
                          title="Enregistrer un feedback négatif"
                        >
                          <ThumbsDown className="w-3 h-3" />
                        </button>
                        {feedbackBannerId === msg.id && (
                          <span className="text-[11px] text-emerald-400 font-medium">
                            Retour enregistré !
                          </span>
                        )}
                      </div>
                    )}

                    {/* Panneau compact optionnel quand l'utilisateur clique sur 👎 */}
                    {pendingDownvoteId === msg.id && !feedbackVotes[msg.id] && (
                      <div className="mt-2 p-2.5 rounded-xl bg-[#090B10] border border-rose-500/30 space-y-2 max-w-md animate-in fade-in duration-150">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-rose-300 font-medium">
                            Qu&apos;est-ce qui pourrait être amélioré ?
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setPendingDownvoteId(null);
                              setDownvoteComment('');
                            }}
                            className="text-gray-500 hover:text-gray-300"
                            title="Fermer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {['Inexact', 'Hors sujet', 'Trop long', 'Incomplet'].map(tag => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() =>
                                setDownvoteComment(prev =>
                                  prev ? `${prev}, ${tag}` : tag
                                )
                              }
                              className="px-2 py-0.5 rounded-md bg-gray-900 hover:bg-gray-800 border border-gray-800 text-[10px] text-gray-300 transition"
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={downvoteComment}
                            onChange={e => setDownvoteComment(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSendFeedback(msg, idx, 'down', downvoteComment);
                              }
                            }}
                            placeholder="Préciser (optionnel)..."
                            maxLength={500}
                            className="flex-1 bg-[#050508] border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-rose-500/50"
                          />
                          <button
                            type="button"
                            disabled={submittingFeedbackId === msg.id}
                            onClick={() => void handleSendFeedback(msg, idx, 'down', downvoteComment)}
                            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-medium transition shrink-0"
                          >
                            Envoyer
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Fenêtre Accordéon repliable "Réflexion" pendant le raisonnement */}
          {isThinking && (
            isAdmin
              ? <ThinkingAccordion thinkingStatus={thinkingStatus} />
              : <ReflectionLine status={thinkingStatus} />
          )}
          </div>
          </>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Floating Scroll Buttons */}
      <div className="absolute right-4 bottom-24 sm:bottom-28 z-20 flex flex-col gap-1.5 opacity-70 hover:opacity-100 transition-opacity">
        <button
          onClick={() => handleScrollUnits('up')}
          className="w-8 h-8 rounded-full bg-[#121622]/90 border border-gray-700 text-gray-300 hover:text-white flex items-center justify-center shadow-lg shadow-black/40 backdrop-blur-md active:scale-95"
          title="Défiler vers le haut"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        <button
          onClick={() => handleScrollUnits('down')}
          className="w-8 h-8 rounded-full bg-[#121622]/90 border border-gray-700 text-gray-300 hover:text-white flex items-center justify-center shadow-lg shadow-black/40 backdrop-blur-md active:scale-95"
          title="Défiler vers le bas"
        >
          <ArrowDown className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Action Pills : îlots flottants avec ombres douces */}
      <div className="shrink-0 flex-shrink-0 px-3.5 sm:px-6 py-1.5 bg-transparent overflow-x-auto flex items-center gap-2 no-scrollbar z-10">
        <div className="max-w-4xl mx-auto w-full flex items-center gap-2">
          {quickPills.map((pill, idx) => (
            <button
              key={idx}
              onClick={() => setInputText(pill.text)}
              className="flex-shrink-0 px-3.5 py-1.5 rounded-full bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-[11px] sm:text-xs font-medium text-gray-300 hover:text-emerald-300 shadow-md shadow-black/30 backdrop-blur-md transition-all active:scale-95"
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {!isAdmin && showLocalMoveIn && onAuthorizeLocalMoveIn && onLaterLocalMoveIn && onLearnMoreLocalMoveIn && (
        <LocalMoveInSheet
          progress={localMoveInProgress}
          onAuthorize={onAuthorizeLocalMoveIn}
          onLater={onLaterLocalMoveIn}
          onLearnMore={onLearnMoreLocalMoveIn}
        />
      )}

      {/* Input Form Bar : capsule flottante avec ombres douces */}
      <div className="shrink-0 flex-shrink-0 px-3.5 sm:px-6 pb-3.5 sm:pb-6 pt-1 bg-transparent z-20">
        <form onSubmit={handleFormSubmit} className="max-w-4xl mx-auto">
          <div className="flex items-end gap-2 rounded-2xl bg-[#121622]/90 backdrop-blur-md border border-gray-800/90 hover:border-gray-700/80 focus-within:border-emerald-500/50 p-2 shadow-2xl shadow-black/60 transition-all">
            {onOpenAttach && (
              <button
                type="button"
                onClick={onOpenAttach}
                className="p-2.5 rounded-xl text-gray-400 hover:bg-gray-800/70 hover:text-emerald-300 transition-all shrink-0"
                title="Joindre un document"
                aria-label="Joindre un document"
              >
                <Paperclip className="w-4 h-4" />
              </button>
            )}
            <textarea
              ref={inputRef}
              rows={1}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder={
                isAdmin
                  ? "Pose une question, écris 'pourquoi...', ou 'retiens: sujet = définition'..."
                  : 'Écris ton message...'
              }
              className="flex-1 w-full max-h-32 min-h-[42px] resize-none overflow-y-auto bg-transparent px-2.5 py-2 text-xs sm:text-sm leading-relaxed text-white placeholder-gray-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleToggleVoice}
              className={`p-2.5 rounded-xl transition-all shrink-0 ${
                isRecording
                  ? 'bg-rose-500/20 text-rose-400 animate-pulse'
                  : 'text-gray-400 hover:bg-gray-800/70 hover:text-white'
              }`}
              title={isRecording ? 'Arrêter dictée' : 'Dicter vocalement en français'}
            >
              {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            {inputText.trim() && (
              <button
                type="submit"
                disabled={isThinking}
                className="p-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white shadow-lg shadow-emerald-950/50 transition active:scale-95 shrink-0"
                title={isThinking ? 'XHYBRIS Nova réfléchit...' : 'Envoyer'}
              >
                {isThinking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
