import type {
  AppConfig,
  ChatMessage,
  LLMProvider,
  TtsVoiceName,
} from '../../types/kaderbot';
import type { AgentProgressEvent } from '../../types/agent';
import {
  AdminSessionError,
  apiService,
  sendAgentMessage,
  sendAgentMessageStream,
  type AgentApiResponse,
  type ChatApiParams,
  type ChatApiResponse,
} from '../../services/apiService';
import { sansAccent } from '../cognition/textPrimitives';

export interface AutoSpeakDirectivePayload {
  text?: string;
  voice?: TtsVoiceName;
}

export interface FastActionCommandInput {
  text: string;
  config: AppConfig;
  conversationMessages: ChatMessage[];
  personalContextBlock?: string;
  allowToolCommands?: boolean;
  onStatus?: (status: string) => void;
  deps?: {
    chat?: (params: ChatApiParams) => Promise<ChatApiResponse>;
    traduire?: typeof apiService.traduire;
    genererIdees?: typeof apiService.genererIdees;
    resumer?: typeof apiService.resumer;
    corriger?: typeof apiService.corriger;
  };
}

export interface FastActionCommandResult {
  handled: boolean;
  reply?: string;
  source?: NonNullable<ChatMessage['meta']>['source'];
  nextProvider?: LLMProvider;
  autoSpeakDirective?: AutoSpeakDirectivePayload;
  ideasLines?: string[];
  groqLogEntry?: { q: string; r: string };
  learnCandidate?: { q: string; r: string };
}

const LANGUES_MAP: Record<string, string> = {
  anglais: 'English',
  english: 'English',
  arabe: 'Arabic',
  arabic: 'Arabic',
  espagnol: 'Spanish',
  spanish: 'Spanish',
  allemand: 'German',
  german: 'German',
  italien: 'Italian',
  italian: 'Italian',
  portugais: 'Portuguese',
  russe: 'Russian',
  chinois: 'Chinese',
  japonais: 'Japanese',
  francais: 'French',
};

const IDEA_STYLES = ['serieux', 'drole', 'poetique', 'absurde', 'creatif', 'scientifique', 'philosophique'] as const;

export function parseIdeaLines(rawResult: string): string[] {
  return (rawResult || '')
    .split('\n')
    .map(l => l.replace(/^\s*(\d+[.)\-:]\s*|[-*]\s*)/, '').trim())
    .filter(Boolean);
}

/**
 * Exécute les commandes d'action rapides côté client (configuration LLM,
 * requête `groq:`, et raccourcis outils `traduis`, `idees`, `resume:`, `corrige`).
 */
export async function tryExecuteFastActionCommand(
  input: FastActionCommandInput
): Promise<FastActionCommandResult> {
  const { text, config, conversationMessages, personalContextBlock, allowToolCommands = true, onStatus, deps } = input;
  const msgLower = text.toLowerCase();

  const chatFn = deps?.chat || apiService.chat;
  const traduireFn = deps?.traduire || apiService.traduire;
  const genererIdeesFn = deps?.genererIdees || apiService.genererIdees;
  const resumerFn = deps?.resumer || apiService.resumer;
  const corrigerFn = deps?.corriger || apiService.corriger;

  if (msgLower === 'groq on') {
    return {
      handled: true,
      nextProvider: 'groq',
      reply: 'Moteur Groq activé.',
      source: 'systeme',
    };
  }

  if (msgLower === 'groq off') {
    return {
      handled: true,
      nextProvider: 'local_only',
      reply: 'Mode 100% local activé.',
      source: 'systeme',
    };
  }

  if (msgLower === 'groq statut') {
    return {
      handled: true,
      reply: `Statut IA :\nMoteur actif : ${config.provider}\nModèle : ${
        config.provider === 'groq' ? config.groqModel : config.geminiModel
      }\nApprentissage auto : ${config.autoLearnFromLLM ? 'Activé' : 'Désactivé'}`,
    };
  }

  if (msgLower.startsWith('groq:')) {
    const q = text.slice(5).trim();
    if (!q) {
      return { handled: true, reply: 'Format : groq: ta question' };
    }
    onStatus?.('Exécute le moteur Groq...');
    const groqBaseHistory = conversationMessages.slice(-5).map(m => ({
      role: m.author === 'Toi' ? ('user' as const) : ('assistant' as const),
      content: m.text,
    }));
    const groqHistory = personalContextBlock
      ? [{ role: 'user' as const, content: personalContextBlock }, ...groqBaseHistory]
      : groqBaseHistory;

    try {
      const res = await chatFn({
        prompt: q,
        history: groqHistory,
        provider: 'groq',
        groqModel: config.groqModel || 'openai/gpt-oss-120b',
        systemPrompt: config.systemPrompt,
      });
      return {
        handled: true,
        reply: res.text,
        source: res.provider === 'gemini' ? 'gemini' : 'groq',
        autoSpeakDirective: res.autoSpeak?.enabled
          ? { text: res.autoSpeak.text, voice: res.autoSpeak.voice }
          : undefined,
        groqLogEntry: { q, r: res.text },
        learnCandidate: config.autoLearnFromLLM ? { q, r: res.text } : undefined,
      };
    } catch (err: any) {
      return {
        handled: true,
        reply: `Erreur Groq : ${err?.message || 'Erreur inconnue'}`,
        source: 'systeme',
      };
    }
  }

  if (!allowToolCommands) {
    return { handled: false };
  }

  if (msgLower.startsWith('traduis en ') || msgLower.startsWith('traduis ')) {
    onStatus?.('Exécute l’outil de traduction...');
    if (!text.includes(':')) {
      return { handled: true, reply: 'Format : traduis en anglais: ton texte ici' };
    }
    const [entete, ...corpsParts] = text.split(':');
    const corps = corpsParts.join(':').trim();
    const enteteClean = sansAccent(entete.toLowerCase()).replace(/^traduis(?:\s+en)?\s*/, '').trim();
    const cible = LANGUES_MAP[enteteClean] || 'English';
    const result = await traduireFn({
      text: corps,
      targetLang: cible,
      provider: config.provider,
      groqModel: config.groqModel,
      openrouterModel: config.openrouterModel,
    });
    return { handled: true, reply: result, source: 'systeme' };
  }

  if (msgLower.startsWith('idees ') || msgLower.startsWith('idées ') || msgLower.startsWith('idees:')) {
    onStatus?.('Génère des idées...');
    if (!text.includes(':')) {
      return { handled: true, reply: 'Format : idees 5: theme  ou  idees 3 drole: theme' };
    }
    const [entete, ...corpsParts] = text.split(':');
    const theme = corpsParts.join(':').trim();
    const matchNb = entete.match(/\d+/);
    const count = matchNb ? Math.max(1, Math.min(15, parseInt(matchNb[0], 10))) : 5;
    let style = 'creatif';
    for (const st of IDEA_STYLES) {
      if (entete.toLowerCase().includes(st)) {
        style = st;
        break;
      }
    }
    const result = await genererIdeesFn({
      theme,
      count,
      style,
      provider: config.provider,
      groqModel: config.groqModel,
      openrouterModel: config.openrouterModel,
    });
    const lines = parseIdeaLines(result);
    const formatted = [`Idées sur : ${theme}`, ...lines.map((l, i) => `${i + 1}. ${l}`)].join('\n');
    return {
      handled: true,
      reply: formatted,
      source: 'systeme',
      ideasLines: lines,
    };
  }

  if (msgLower.startsWith('resume:')) {
    onStatus?.('Résume le texte...');
    const corps = text.split(':')[1]?.trim();
    if (corps && corps.length > 80) {
      const res = await resumerFn({
        text: corps,
        provider: config.provider,
        groqModel: config.groqModel,
        openrouterModel: config.openrouterModel,
      });
      return { handled: true, reply: res, source: 'systeme' };
    }
  }

  if (msgLower.startsWith('corrige:') || msgLower.startsWith('corrige ')) {
    onStatus?.('Corrige le texte...');
    const corps = text.includes(':') ? text.split(':')[1].trim() : text.slice(7).trim();
    if (corps) {
      const result = await corrigerFn({
        text: corps,
        provider: config.provider,
        groqModel: config.groqModel,
        openrouterModel: config.openrouterModel,
      });
      return { handled: true, reply: result, source: 'systeme' };
    }
  }

  return { handled: false };
}

export interface RemoteAgentDispatchInput {
  promptToSend: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  config: AppConfig;
  isAdmin: boolean;
  hasActiveDocs: boolean;
  isContinueCommand: boolean;
  onStatus?: (status: string) => void;
  onTraceCaptured?: (toolTrace: AgentApiResponse['toolTrace']) => Promise<void> | void;
  deps?: {
    sendAgentMessageStream?: typeof sendAgentMessageStream;
    sendAgentMessage?: typeof sendAgentMessage;
    chat?: (params: ChatApiParams) => Promise<ChatApiResponse>;
  };
}

export interface RemoteAgentDispatchResult {
  responseText: string;
  botSource: NonNullable<ChatMessage['meta']>['source'];
  metaPayload: NonNullable<ChatMessage['meta']>;
  autoSpeakDirective?: AutoSpeakDirectivePayload;
  activatedAgent: boolean;
}

export function mapAgentProviderToMetaSource(provider?: string): NonNullable<ChatMessage['meta']>['source'] {
  if (provider === 'groq-agent') return 'groq-agent';
  if (provider === 'openrouter-agent') return 'openrouter-agent';
  if (provider === 'groq-chat') return 'groq-chat';
  if (provider === 'openrouter') return 'openrouter';
  if (provider === 'gemini' || provider === 'gemini-agent') return 'gemini';
  return 'groq';
}

/**
 * Exécute la boucle agentique distante (`/api/agent/stream` → `/api/agent` → `/api/chat`)
 * en normalisant les statuts de progression, les méta-données et les directives vocales.
 */
export async function dispatchRemoteAgentAction(
  input: RemoteAgentDispatchInput
): Promise<RemoteAgentDispatchResult> {
  const {
    promptToSend,
    history,
    config,
    isAdmin,
    hasActiveDocs,
    isContinueCommand,
    onStatus,
    onTraceCaptured,
    deps,
  } = input;

  const streamFn = deps?.sendAgentMessageStream || sendAgentMessageStream;
  const agentFn = deps?.sendAgentMessage || sendAgentMessage;
  const chatFn = deps?.chat || apiService.chat;

  try {
    if (!hasActiveDocs) {
      onStatus?.(
        isAdmin
          ? isContinueCommand
            ? 'Boucle ReAct : finalisation et synthèse finale...'
            : 'Boucle ReAct : Pensée → Action → Observation (jusqu’à 25 itérations)...'
          : 'Exécute un outil...'
      );
    }

    let agentRes: AgentApiResponse;
    try {
      agentRes = await streamFn(promptToSend, history, isAdmin, (event: AgentProgressEvent) => {
        if (hasActiveDocs) return;
        if (event.type === 'phase') onStatus?.(event.phase);
        else if (event.type === 'tool_start') onStatus?.(`Exécute ${event.tool}...`);
        else if (event.type === 'tool_complete') {
          onStatus?.(event.status === 'error' ? `Erreur dans ${event.tool}` : `${event.tool} terminé`);
        }
      });
    } catch (streamErr) {
      console.warn('[AGENT STREAM] Flux indisponible, fallback POST classique:', streamErr);
      agentRes = await agentFn(promptToSend, history, isAdmin);
    }

    if (!agentRes.pendingAction && onTraceCaptured) {
      await onTraceCaptured(agentRes.toolTrace);
    }

    const responseText =
      (agentRes.text || agentRes.question || '').trim() ||
      "Désolé, je n'ai pas pu formuler de réponse complète. Peux-tu reformuler ta question ?";

    const autoSpeakDirective = agentRes.autoSpeak?.enabled
      ? { text: agentRes.autoSpeak.text, voice: agentRes.autoSpeak.voice }
      : undefined;

    const botSource = mapAgentProviderToMetaSource(agentRes.provider);

    return {
      responseText,
      botSource,
      metaPayload: {
        source: botSource,
        model: agentRes.model,
        toolTrace: agentRes.toolTrace,
        isFallback: agentRes.isFallback,
        fallbackReason: agentRes.fallbackReason,
        routedTo: agentRes.routedTo,
        pendingAction: agentRes.pendingAction,
      },
      autoSpeakDirective,
      activatedAgent:
        agentRes.provider === 'groq-agent' ||
        agentRes.provider === 'openrouter-agent' ||
        agentRes.routedTo === 'agent',
    };
  } catch (agentErr: any) {
    if (isAdmin && agentErr instanceof AdminSessionError) {
      throw agentErr;
    }

    console.warn('Endpoint /api/agent indisponible ou erreur, bascule vers /api/chat:', agentErr?.message);
    onStatus?.('Synthétise la réponse...');

    const chatRes = await chatFn({
      prompt: promptToSend,
      history,
      provider: config.provider,
      groqModel: config.groqModel || 'openai/gpt-oss-120b',
      openrouterModel: config.openrouterModel || 'meta-llama/llama-3.3-70b-instruct:free',
      systemPrompt: config.systemPrompt,
    });

    const botSource: NonNullable<ChatMessage['meta']>['source'] =
      chatRes.provider === 'openrouter'
        ? 'openrouter'
        : chatRes.provider === 'groq'
        ? 'groq'
        : 'gemini';

    return {
      responseText: chatRes.text,
      botSource,
      metaPayload: {
        source: botSource,
        model: chatRes.model,
        isFallback: true,
        fallbackReason: `Mode dégradé /api/chat (${agentErr?.message || 'erreur'})`,
      },
      autoSpeakDirective: chatRes.autoSpeak?.enabled
        ? { text: chatRes.autoSpeak.text, voice: chatRes.autoSpeak.voice }
        : undefined,
      activatedAgent: false,
    };
  }
}
