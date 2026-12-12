import type { AgentProgressEvent, AgentToolDefinition } from '../../types/agent';
import type { ModelRouterDeps } from '../../agent/modelRouter';
import {
  ensureIdentityHydratedOnBoot,
  resolveIdentityContext,
} from '../identity/server';
import {
  extractAutoSpeakFromTurn,
  type AutoSpeakDirective,
} from '../../server/ttsService';

export interface ActionSpeechResult {
  text?: string;
  toolTrace?: any[];
  autoSpeak?: AutoSpeakDirective;
}

export interface ChatActionInput {
  prompt: string;
  history?: Array<{ role: string; content: string }>;
  provider?: string;
  groqModel?: string;
  openrouterModel?: string;
  systemPrompt?: string;
}

export interface ChatActionResult {
  text: string;
  provider: string;
  model?: string;
  isFallback?: boolean;
  fallbackReason?: string;
  autoSpeak?: AutoSpeakDirective;
}

export interface AgentActionInput {
  prompt: string;
  history?: Array<{ role: string; content: string }>;
  systemPrompt?: string;
  isAdminAuthenticated: boolean;
}

export interface AgentActionResult {
  text?: string;
  provider: string;
  model?: string;
  toolTrace: any[];
  awaitingUser?: boolean;
  question?: string;
  isFallback?: boolean;
  fallbackReason?: string;
  routedTo: 'chat' | 'agent';
  pendingAction?: any;
  autoSpeak?: AutoSpeakDirective;
}

export interface ActionExecutorDeps {
  callGeminiWithFallback: (...args: any[]) => Promise<{ text: string; model: string }>;
  callGroqWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  callOpenRouterWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  defaultSystemPrompt: string;
  agentSystemPrompt: string;
  classifyIntentWithRouter: (...args: any[]) => Promise<'CHAT' | 'AGENT'>;
  runAgentLoop: (...args: any[]) => Promise<any>;
  modelRouterDeps: ModelRouterDeps;
  adminTools: AgentToolDefinition[];
  publicTools: AgentToolDefinition[];
  groqApiKey?: string;
  openRouterApiKey?: string;
  ensureIdentityHydrated?: () => Promise<void>;
  resolveIdentity?: typeof resolveIdentityContext;
  extractAutoSpeak?: typeof extractAutoSpeakFromTurn;
}

const FORCE_ADMIN_AGENT_REGEX =
  /(\bsrc\b|src\/|patch|self_modify|self-?modify|code_workspace|execute_code|workspace|fichier|modifi|am[ée]lior|inspect|analys|lis\b|lire\b|ex[ée]cut|python|javascript|test|code|identit[ée]|update_identity)/i;

export function finalizeSpeechPayload<T extends { text?: string; toolTrace?: any[] }>(
  payload: T,
  extractFn: typeof extractAutoSpeakFromTurn = extractAutoSpeakFromTurn
): T & { autoSpeak?: AutoSpeakDirective } {
  const { cleanText, autoSpeak } = extractFn(payload.text || '', payload.toolTrace || []);
  return {
    ...payload,
    text: cleanText,
    ...(autoSpeak ? { autoSpeak } : {}),
  };
}

/**
 * Exécute l'action conversationnelle directe (`/api/chat`) en résolvant l'identité
 * puis en appliquant la cascade OpenRouter / Groq → Gemini.
 */
export async function executeChatAction(
  input: ChatActionInput,
  deps: Pick<
    ActionExecutorDeps,
    | 'callGeminiWithFallback'
    | 'callGroqWithFallback'
    | 'callOpenRouterWithFallback'
    | 'defaultSystemPrompt'
    | 'groqApiKey'
    | 'openRouterApiKey'
    | 'ensureIdentityHydrated'
    | 'resolveIdentity'
    | 'extractAutoSpeak'
  >
): Promise<ChatActionResult> {
  const {
    prompt,
    history = [],
    provider = 'gemini',
    groqModel = 'openai/gpt-oss-120b',
    openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free',
    systemPrompt = deps.defaultSystemPrompt,
  } = input;

  const hydrateFn = deps.ensureIdentityHydrated || ensureIdentityHydratedOnBoot;
  const resolveIdentityFn = deps.resolveIdentity || resolveIdentityContext;
  const extractSpeechFn = deps.extractAutoSpeak || extractAutoSpeakFromTurn;

  await hydrateFn();
  const identityContext = await resolveIdentityFn({
    mode: 'chat',
    basePrompt: systemPrompt,
  });
  const effectiveSystemPrompt = identityContext.systemPrompt;

  const formattedHistory = history
    .map(h => `${h.role === 'user' ? 'Utilisateur' : 'XHYBRIS Nova'}: ${h.content}`)
    .join('\n');
  const geminiChatPrompt = formattedHistory
    ? `Historique récent:\n${formattedHistory}\n\nUtilisateur: ${prompt}\nXHYBRIS Nova:`
    : `Utilisateur: ${prompt}\nXHYBRIS Nova:`;

  // A. OpenRouter
  if (provider === 'openrouter') {
    const serverOpenRouterKey = deps.openRouterApiKey !== undefined ? deps.openRouterApiKey : process.env.OPENROUTER_API_KEY;
    if (!serverOpenRouterKey) {
      console.warn('Pas de OPENROUTER_API_KEY sur le serveur, bascule transparente sur Gemini (GEMINI_API_KEY)');
      const geminiRes = await deps.callGeminiWithFallback(geminiChatPrompt, effectiveSystemPrompt);
      return finalizeSpeechPayload(
        {
          text: geminiRes.text,
          provider: 'gemini',
          model: geminiRes.model,
          isFallback: true,
          fallbackReason: 'Aucune variable OPENROUTER_API_KEY configurée sur le serveur',
        },
        extractSpeechFn
      );
    }

    try {
      const { text, actualModel } = await deps.callOpenRouterWithFallback(
        prompt,
        effectiveSystemPrompt,
        serverOpenRouterKey,
        openrouterModel,
        history
      );
      return finalizeSpeechPayload({ text, provider: 'openrouter', model: actualModel }, extractSpeechFn);
    } catch (openRouterErr: any) {
      console.warn(`OpenRouter indisponible (${openRouterErr.message}), bascule de secours sur Gemini...`);
      const geminiRes = await deps.callGeminiWithFallback(geminiChatPrompt, effectiveSystemPrompt);
      return finalizeSpeechPayload(
        {
          text: geminiRes.text,
          provider: 'gemini',
          model: geminiRes.model,
          isFallback: true,
          fallbackReason: openRouterErr.message,
        },
        extractSpeechFn
      );
    }
  }

  // B. Groq
  if (provider === 'groq') {
    const serverGroqKey = deps.groqApiKey !== undefined ? deps.groqApiKey : process.env.GROQ_API_KEY;
    if (!serverGroqKey) {
      console.warn('Pas de GROQ_API_KEY sur le serveur, bascule transparente sur Gemini (GEMINI_API_KEY)');
      const geminiRes = await deps.callGeminiWithFallback(geminiChatPrompt, effectiveSystemPrompt);
      return finalizeSpeechPayload(
        {
          text: geminiRes.text,
          provider: 'gemini',
          model: geminiRes.model,
          isFallback: true,
          fallbackReason: 'Aucune variable GROQ_API_KEY configurée sur le serveur',
        },
        extractSpeechFn
      );
    }

    try {
      const { text, actualModel } = await deps.callGroqWithFallback(
        prompt,
        effectiveSystemPrompt,
        serverGroqKey,
        groqModel,
        history
      );
      return finalizeSpeechPayload({ text, provider: 'groq', model: actualModel }, extractSpeechFn);
    } catch (groqErr: any) {
      console.warn(`Groq indisponible (${groqErr.message}), bascule de secours sur Gemini...`);
      const geminiRes = await deps.callGeminiWithFallback(geminiChatPrompt, effectiveSystemPrompt);
      return finalizeSpeechPayload(
        {
          text: geminiRes.text,
          provider: 'gemini',
          model: geminiRes.model,
          isFallback: true,
          fallbackReason: groqErr.message,
        },
        extractSpeechFn
      );
    }
  }

  // C. Gemini par défaut
  const geminiRes = await deps.callGeminiWithFallback(geminiChatPrompt, effectiveSystemPrompt);
  return finalizeSpeechPayload(
    { text: geminiRes.text, provider: 'gemini', model: geminiRes.model },
    extractSpeechFn
  );
}

/**
 * Point d'entrée unifié du domaine Action côté serveur (`/api/agent`) :
 * résout l'identité, classifie l'intention (CHAT vs AGENT), et orchestre la boucle ReAct.
 */
export async function executeAgentAction(
  input: AgentActionInput,
  deps: ActionExecutorDeps
): Promise<AgentActionResult> {
  const { prompt, history = [], systemPrompt, isAdminAuthenticated } = input;
  const allowedTools = isAdminAuthenticated ? deps.adminTools : deps.publicTools;

  const hydrateFn = deps.ensureIdentityHydrated || ensureIdentityHydratedOnBoot;
  const resolveIdentityFn = deps.resolveIdentity || resolveIdentityContext;
  const extractSpeechFn = deps.extractAutoSpeak || extractAutoSpeakFromTurn;

  const normalizedPrompt = prompt.toLowerCase();
  const forceAdminAgent = isAdminAuthenticated && FORCE_ADMIN_AGENT_REGEX.test(normalizedPrompt);
  const intent = forceAdminAgent ? 'AGENT' : await deps.classifyIntentWithRouter(prompt, history);

  await hydrateFn();
  const basePrompt = systemPrompt || deps.agentSystemPrompt;
  const identityContext = await resolveIdentityFn({
    mode: 'agent',
    basePrompt,
    isAdmin: isAdminAuthenticated,
  });
  const effectiveSystemPrompt = identityContext.systemPrompt;

  if (intent === 'CHAT') {
    const serverGroqKey = (deps.groqApiKey !== undefined ? deps.groqApiKey : process.env.GROQ_API_KEY)?.trim();
    if (serverGroqKey) {
      try {
        const chatRes = await deps.callGroqWithFallback(
          prompt,
          effectiveSystemPrompt,
          serverGroqKey,
          'openai/gpt-oss-120b',
          history
        );
        if (chatRes.text && chatRes.text.trim()) {
          return finalizeSpeechPayload(
            {
              text: chatRes.text.trim(),
              provider: 'groq-chat',
              model: chatRes.actualModel,
              routedTo: 'chat' as const,
              toolTrace: [],
              isFallback: false,
            },
            extractSpeechFn
          );
        }
      } catch (chatErr: any) {
        console.warn(`[ROUTER AGENT] Groq chat direct a échoué (${chatErr.message}), bascule sur Gemini...`);
      }
    }

    try {
      const formattedHistory = history
        .map(h => `${h.role === 'user' ? 'Utilisateur' : 'XHYBRIS Nova'}: ${h.content}`)
        .join('\n');
      const fullPrompt = `${effectiveSystemPrompt}\n\nHistorique récent:\n${formattedHistory}\n\nUtilisateur: ${prompt}\nXHYBRIS Nova:`;
      const geminiRes = await deps.callGeminiWithFallback(fullPrompt, effectiveSystemPrompt);
      return finalizeSpeechPayload(
        {
          text: geminiRes.text,
          provider: 'gemini',
          model: geminiRes.model,
          routedTo: 'chat' as const,
          toolTrace: [],
          isFallback: true,
          fallbackReason: 'Groq indisponible pour le mode chat direct',
        },
        extractSpeechFn
      );
    } catch (geminiErr: any) {
      console.warn(
        `[ROUTER AGENT] Gemini chat direct a échoué (${geminiErr.message}), exécution de la boucle agent complète...`
      );
    }
  }

  const agentResult = await deps.runAgentLoop(
    prompt,
    history,
    deps.modelRouterDeps,
    effectiveSystemPrompt,
    allowedTools
  );
  return finalizeSpeechPayload(
    {
      ...agentResult,
      routedTo: 'agent' as const,
    },
    extractSpeechFn
  );
}

/**
 * Exécute la boucle ReAct en mode streaming SSE (`/api/agent/stream`).
 */
export async function executeAgentStreamAction(
  input: AgentActionInput,
  deps: Pick<
    ActionExecutorDeps,
    | 'agentSystemPrompt'
    | 'runAgentLoop'
    | 'modelRouterDeps'
    | 'adminTools'
    | 'publicTools'
    | 'ensureIdentityHydrated'
    | 'resolveIdentity'
    | 'extractAutoSpeak'
  >,
  sendEvent: (event: AgentProgressEvent | { type: 'final'; response: AgentActionResult } | { type: 'complete' }) => void
): Promise<AgentActionResult> {
  const { prompt, history = [], systemPrompt, isAdminAuthenticated } = input;
  const hydrateFn = deps.ensureIdentityHydrated || ensureIdentityHydratedOnBoot;
  const resolveIdentityFn = deps.resolveIdentity || resolveIdentityContext;
  const extractSpeechFn = deps.extractAutoSpeak || extractAutoSpeakFromTurn;

  await hydrateFn();
  const allowedTools = isAdminAuthenticated ? deps.adminTools : deps.publicTools;
  const identityContext = await resolveIdentityFn({
    mode: 'agent',
    basePrompt: systemPrompt || deps.agentSystemPrompt,
    isAdmin: isAdminAuthenticated,
  });

  sendEvent({ type: 'phase', phase: 'Démarre la boucle ReAct' });

  const agentResult = await deps.runAgentLoop(
    prompt,
    history,
    deps.modelRouterDeps,
    identityContext.systemPrompt,
    allowedTools,
    (event: AgentProgressEvent) => sendEvent(event)
  );

  const finalized = finalizeSpeechPayload(
    {
      ...agentResult,
      routedTo: 'agent' as const,
    },
    extractSpeechFn
  ) as AgentActionResult;

  sendEvent({ type: 'final', response: finalized });
  sendEvent({ type: 'complete' });
  return finalized;
}
