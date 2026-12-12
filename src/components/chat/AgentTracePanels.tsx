import React, { useState } from 'react';
import {
  Brain,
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
} from 'lucide-react';
import { PendingAgentAction, ToolExecutionTrace } from '../../types/kaderbot';

export const ReflectionLine: React.FC<{ complete?: boolean; status?: string }> = ({ complete = false, status }) => (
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

export const PublicReflectionTimeline: React.FC<{ toolTrace?: ToolExecutionTrace[] }> = ({ toolTrace }) => {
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

interface ThinkingAccordionProps {
  thinkingStatus?: string;
}

/**
 * Composant Accordéon repliable affiché pendant que XHYBRIS Nova réfléchit (live thinking).
 * Permet de cliquer sur "Réflexion" pour voir les détails en direct de l'étape de raisonnement.
 */
export const ThinkingAccordion: React.FC<ThinkingAccordionProps> = ({ thinkingStatus }) => {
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
export const AgentTraceAccordion: React.FC<AgentTraceAccordionProps> = ({ toolTrace }) => {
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

export const AgentActionApproval: React.FC<AgentActionApprovalProps> = ({ action, onDecision }) => {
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
