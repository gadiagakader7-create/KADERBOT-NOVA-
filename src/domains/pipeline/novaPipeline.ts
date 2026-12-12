import type {
  AppConfig,
  ChatMessage,
  LinksStore,
  LLMProvider,
  MemoryStore,
  RulesStore,
  SynonymsStore,
} from '../../types/kaderbot';
import type { AgentApiResponse } from '../../services/apiService';
import { isAssistantIdentityQuestion } from '../identity';
import {
  assembleDocumentContext,
  assemblePersonalMemoryBlock,
  resolveLocalOnlyCognition,
  sansAccent,
  thinkCognition,
  tryExecuteLocalCognitionCommand,
  tryExecutePersonalNotesCommand,
  type LocalCognitionCommandInput,
} from '../cognition';
import {
  dispatchRemoteAgentAction,
  tryExecuteFastActionCommand,
  type AutoSpeakDirectivePayload,
} from '../action';

export interface NovaIdentityStage {
  isSelfIdentityQuestion: boolean;
  identityCutOffMs: number;
}

export interface NovaPipelineInput {
  text: string;
  config: AppConfig;
  isAdmin: boolean;
  threadId?: string | null;
  activeDocIds: string[];
  conversationMessages: ChatMessage[];
  memoire: MemoryStore;
  regles: RulesStore;
  liens: LinksStore;
  synonymes: SynonymsStore;
  contexte: string[];
  sessions: string[];
  modifiedIdentityTerms?: Iterable<string>;
  lastIdentityUpdatedAtMs?: number;
  cognitionCallbacks: LocalCognitionCommandInput['callbacks'];
  uiCallbacks: {
    setIsThinking: (thinking: boolean) => void;
    setThinkingStatus: (status: string) => void;
    setPublicThinkingStatus: (status: string) => void;
    onTraceCaptured?: (toolTrace: AgentApiResponse['toolTrace']) => Promise<void> | void;
  };
  deps?: {
    tryExecutePersonalNotesCommand?: typeof tryExecutePersonalNotesCommand;
    tryExecuteLocalCognitionCommand?: typeof tryExecuteLocalCognitionCommand;
    tryExecuteFastActionCommand?: typeof tryExecuteFastActionCommand;
    assemblePersonalMemoryBlock?: typeof assemblePersonalMemoryBlock;
    assembleDocumentContext?: typeof assembleDocumentContext;
    thinkCognition?: typeof thinkCognition;
    resolveLocalOnlyCognition?: typeof resolveLocalOnlyCognition;
    dispatchRemoteAgentAction?: typeof dispatchRemoteAgentAction;
  };
}

export interface NovaPipelineResult {
  handled: boolean;
  stage: 'identity' | 'cognition' | 'action';
  reply?: string;
  meta?: ChatMessage['meta'];
  autoSpeakDirective?: AutoSpeakDirectivePayload;
  activatedAgent?: boolean;
  nextProvider?: LLMProvider;
  ideasLines?: string[];
  groqLogEntry?: { q: string; r: string };
  learnCandidate?: {
    q: string;
    r: string;
    provider: 'groq' | 'gemini';
  };
  pushContextSubject?: string;
  memoireMutated?: boolean;
  baseHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  isSelfIdentityQuestion: boolean;
  hasActiveDocs: boolean;
  personalContextBlock: string;
  shouldProcessLayeredMemory?: boolean;
  shouldAutoLearn?: boolean;
}

/**
 * Maillon 1 du pipeline côté navigateur : Identité ("Qui suis-je ?").
 */
export function resolveNovaIdentityStage(
  text: string,
  modifiedIdentityTerms?: Iterable<string>,
  lastIdentityUpdatedAtMs = 0
): NovaIdentityStage {
  const isSelfIdentityQuestion = isAssistantIdentityQuestion(text, modifiedIdentityTerms);
  return {
    isSelfIdentityQuestion,
    identityCutOffMs: isSelfIdentityQuestion ? lastIdentityUpdatedAtMs : 0,
  };
}

/**
 * Pipeline unifié de XHYBRIS Nova :
 *   1. IDENTITY  (Qui suis-je ?)
 *   2. COGNITION (Que sais-je ? — notes, mémoire à 3 couches, documents, graphes, embeddings, local_only)
 *   3. ACTION    (Que faire ? — commandes rapides LLM/outils & boucle ReAct /api/agent)
 */
export async function runNovaPipeline(input: NovaPipelineInput): Promise<NovaPipelineResult> {
  const {
    text,
    config,
    isAdmin,
    threadId,
    activeDocIds,
    conversationMessages,
    memoire,
    regles,
    liens,
    synonymes,
    contexte,
    sessions,
    modifiedIdentityTerms,
    lastIdentityUpdatedAtMs = 0,
    cognitionCallbacks,
    uiCallbacks,
    deps,
  } = input;

  const notesCmdFn = deps?.tryExecutePersonalNotesCommand || tryExecutePersonalNotesCommand;
  const localCmdFn = deps?.tryExecuteLocalCognitionCommand || tryExecuteLocalCognitionCommand;
  const fastCmdFn = deps?.tryExecuteFastActionCommand || tryExecuteFastActionCommand;
  const assemblePersonalFn = deps?.assemblePersonalMemoryBlock || assemblePersonalMemoryBlock;
  const assembleDocsFn = deps?.assembleDocumentContext || assembleDocumentContext;
  const thinkFn = deps?.thinkCognition || thinkCognition;
  const localOnlyFn = deps?.resolveLocalOnlyCognition || resolveLocalOnlyCognition;
  const dispatchRemoteFn = deps?.dispatchRemoteAgentAction || dispatchRemoteAgentAction;

  // === MAILLON 1 : IDENTITY (Qui suis-je ?) ===
  const identityStage = resolveNovaIdentityStage(text, modifiedIdentityTerms, lastIdentityUpdatedAtMs);

  // === MAILLON 2 (pré-étape) : NOTES PERSONNELLES LOCALES ===
  const notesResult = await notesCmdFn(text);
  if (notesResult.handled) {
    return {
      handled: true,
      stage: 'cognition',
      reply: notesResult.reply,
      meta: notesResult.source ? { source: notesResult.source } : undefined,
      isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
      hasActiveDocs: false,
      personalContextBlock: '',
    };
  }

  // === MAILLON 2 (assemblage contexte) : MÉMOIRE À 3 COUCHES + DOCUMENTS ===
  const [personalContextBlock, docContext] = await Promise.all([
    assemblePersonalFn({ query: text, threadId }),
    assembleDocsFn({ query: text, activeDocIds }),
  ]);
  const { promptToSend, hasActiveDocs, wasDocsTruncated } = docContext;

  if (!hasActiveDocs) {
    const msgLower = text.toLowerCase();

    // Commandes rapides de configuration LLM (`groq on/off/statut`, `groq: ...`)
    if (
      msgLower === 'groq on' ||
      msgLower === 'groq off' ||
      msgLower === 'groq statut' ||
      msgLower.startsWith('groq:')
    ) {
      const fastRes = await fastCmdFn({
        text,
        config,
        conversationMessages,
        personalContextBlock,
        allowToolCommands: false,
        onStatus: status => {
          uiCallbacks.setIsThinking(true);
          uiCallbacks.setPublicThinkingStatus(status);
        },
      });
      if (fastRes.handled) {
        return {
          handled: true,
          stage: 'action',
          reply: fastRes.reply,
          meta: fastRes.source ? { source: fastRes.source } : undefined,
          autoSpeakDirective: fastRes.autoSpeakDirective,
          nextProvider: fastRes.nextProvider,
          groqLogEntry: fastRes.groqLogEntry,
          learnCandidate: fastRes.learnCandidate
            ? { ...fastRes.learnCandidate, provider: 'groq' }
            : undefined,
          isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
          hasActiveDocs,
          personalContextBlock,
        };
      }
    }

    // Commandes cognitives locales (contexte, sessions, graphe, retiens, oublier, chercher, proche, salutations)
    const localCmdRes = await localCmdFn({
      text,
      activeSession: config.activeSession,
      sessions,
      memoire,
      regles,
      liens,
      contexte,
      callbacks: cognitionCallbacks,
    });
    if (localCmdRes.handled) {
      return {
        handled: true,
        stage: 'cognition',
        reply: localCmdRes.reply,
        meta: localCmdRes.source
          ? { source: localCmdRes.source, ...(localCmdRes.sujet ? { sujet: localCmdRes.sujet } : {}) }
          : undefined,
        isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
        hasActiveDocs,
        personalContextBlock,
      };
    }
  }

  // === MAILLON 2 (cognition profonde) : SÉMANTIQUE, INFÉRENCE, Q&A, CALCUL ===
  const isContinueCommand = /^(continue|continuer|suite|poursuis|poursuivre|vas-y|go)\b/i.test(text.trim());
  uiCallbacks.setThinkingStatus(
    hasActiveDocs
      ? isAdmin
        ? 'Analyse des documents activés...'
        : 'Analyse du document...'
      : isAdmin
      ? isContinueCommand
        ? 'Poursuite de la recherche et synthèse en cours...'
        : 'Recherche et réflexion en cours...'
      : 'Réfléchis'
  );
  uiCallbacks.setIsThinking(true);

  const shouldRunLocalCognitiveEngine =
    !hasActiveDocs && !(identityStage.isSelfIdentityQuestion && config.provider !== 'local_only');

  const cognitionResult = await thinkFn({
    query: text,
    threadId,
    activeDocIds,
    conversationMessages,
    memoire,
    regles,
    liens,
    synonymes,
    contexte,
    provider: config.provider,
    systemPrompt: config.systemPrompt,
    modifiedIdentityTerms,
    skipLocalLookup: !shouldRunLocalCognitiveEngine,
    deferLocalOnlyFallback: true,
    precomputedContext: {
      personalContextBlock,
      promptToSend,
      hasActiveDocs,
      wasDocsTruncated,
    },
    onStatus: status => uiCallbacks.setPublicThinkingStatus(status),
  });

  if (cognitionResult.answeredLocally && cognitionResult.localReply) {
    return {
      handled: true,
      stage: 'cognition',
      reply: cognitionResult.localReply.text,
      meta: {
        source: cognitionResult.localReply.source,
        ...(cognitionResult.localReply.sujet ? { sujet: cognitionResult.localReply.sujet } : {}),
      },
      pushContextSubject: cognitionResult.localReply.pushContextSubject,
      memoireMutated: cognitionResult.localReply.memoireMutated,
      isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
      hasActiveDocs,
      personalContextBlock,
    };
  }

  // Commandes outils rapides (traduction, idées, résumé, correction) & mode local_only
  if (shouldRunLocalCognitiveEngine) {
    const fastToolRes = await fastCmdFn({
      text,
      config,
      conversationMessages,
      personalContextBlock,
      allowToolCommands: true,
      onStatus: status => uiCallbacks.setPublicThinkingStatus(status),
    });
    if (fastToolRes.handled) {
      return {
        handled: true,
        stage: 'action',
        reply: fastToolRes.reply,
        meta: fastToolRes.source ? { source: fastToolRes.source } : undefined,
        autoSpeakDirective: fastToolRes.autoSpeakDirective,
        ideasLines: fastToolRes.ideasLines,
        isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
        hasActiveDocs,
        personalContextBlock,
      };
    }

    if (config.provider === 'local_only') {
      const localOnlyReply = await localOnlyFn({
        query: text,
        memoire,
        regles,
        liens,
        synonymes,
        contexte,
        systemPrompt: config.systemPrompt,
        onStatus: status => uiCallbacks.setPublicThinkingStatus(status),
      });
      return {
        handled: true,
        stage: 'cognition',
        reply: localOnlyReply.text,
        meta: { source: localOnlyReply.source },
        isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
        hasActiveDocs,
        personalContextBlock,
      };
    }
  }

  // === MAILLON 3 : ACTION (Boucle ReAct /api/agent/stream → /api/agent → /api/chat) ===
  const historyCandidates =
    identityStage.identityCutOffMs > 0
      ? conversationMessages.filter(m => (m.createdAtMs ?? 0) >= identityStage.identityCutOffMs)
      : conversationMessages;
  const baseHistory = historyCandidates.slice(-10).map(m => ({
    role: m.author === 'Toi' ? ('user' as const) : ('assistant' as const),
    content: m.text,
  }));
  const historyFormatted = personalContextBlock
    ? [{ role: 'user' as const, content: personalContextBlock }, ...baseHistory]
    : baseHistory;

  const dispatched = await dispatchRemoteFn({
    promptToSend,
    history: historyFormatted,
    config,
    isAdmin,
    hasActiveDocs,
    isContinueCommand,
    onStatus: status => uiCallbacks.setThinkingStatus(status),
    onTraceCaptured: uiCallbacks.onTraceCaptured,
  });

  let responseText = dispatched.responseText;
  if (wasDocsTruncated) {
    responseText = `⚠️ Document tronqué aux 12 000 premiers caractères.\n\n${responseText}`;
  }

  const hasPersonalTrace = Boolean(
    dispatched.metaPayload.toolTrace?.some(
      t => t.status === 'success' && (t.tool === 'create_note' || t.tool === 'memo_store')
    )
  );
  const isPersonalQuery =
    /\b(?:de moi|sur moi|me concerne|me connais|sais[- ]tu de moi)\b/i.test(
      sansAccent(text.toLowerCase())
    );

  return {
    handled: true,
    stage: 'action',
    reply: responseText,
    meta: dispatched.metaPayload,
    autoSpeakDirective: dispatched.autoSpeakDirective,
    activatedAgent: dispatched.activatedAgent,
    groqLogEntry: { q: text, r: responseText },
    baseHistory,
    isSelfIdentityQuestion: identityStage.isSelfIdentityQuestion,
    hasActiveDocs,
    personalContextBlock,
    shouldProcessLayeredMemory: !dispatched.metaPayload.pendingAction,
    shouldAutoLearn:
      !hasActiveDocs &&
      !hasPersonalTrace &&
      !identityStage.isSelfIdentityQuestion &&
      !(personalContextBlock && isPersonalQuery) &&
      config.autoLearnFromLLM &&
      !dispatched.metaPayload.pendingAction,
    learnCandidate: {
      q: text,
      r: responseText,
      provider: dispatched.botSource === 'groq' || dispatched.botSource === 'groq-chat' ? 'groq' : 'gemini',
    },
  };
}
