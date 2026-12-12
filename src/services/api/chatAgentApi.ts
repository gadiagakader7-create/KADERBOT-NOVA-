import { PendingAgentAction, ToolExecutionTrace, TtsVoiceName } from '../../types/kaderbot';
import type { AgentProgressEvent } from '../../types/agent';
import {
  adminFetch,
  AdminSessionError,
  hasAdminSession,
  resolveApiUrl,
} from './apiClient';

export interface ChatApiParams {
  prompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  provider: 'gemini' | 'groq' | 'openrouter' | 'local_only';
  groqModel?: string;
  openrouterModel?: string;
  systemPrompt?: string;
}

export interface AutoSpeakDirective {
  enabled: boolean;
  text?: string;
  voice?: TtsVoiceName;
}

export interface ChatApiResponse {
  text: string;
  provider: string;
  model?: string;
  isFallback?: boolean;
  fallbackReason?: string;
  autoSpeak?: AutoSpeakDirective;
}

export interface AgentApiResponse {
  text?: string;
  provider: string;
  model?: string;
  toolTrace: ToolExecutionTrace[];
  awaitingUser?: boolean;
  question?: string;
  isFallback?: boolean;
  fallbackReason?: string;
  routedTo?: 'chat' | 'agent';
  pendingAction?: PendingAgentAction;
  autoSpeak?: AutoSpeakDirective;
}

export interface AgentActionDecisionResponse {
  ok: boolean;
  text: string;
  provider: string;
  toolTrace: ToolExecutionTrace[];
}

export async function sendAgentMessageStream(
  prompt: string,
  history: Array<{ role: string; content: string }> = [],
  isAdmin = false,
  onProgress?: (event: AgentProgressEvent) => void
): Promise<AgentApiResponse> {
  const res = isAdmin
    ? await adminFetch('/api/agent/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, history, isAdmin: true }),
      })
    : await fetch(resolveApiUrl('/api/agent/stream'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, history, isAdmin: false }),
      });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
    throw new Error(err.error || `Erreur serveur (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResponse: AgentApiResponse | undefined;
  const consume = (chunk: string) => {
    buffer += chunk;
    const messages = buffer.split('\n\n');
    buffer = messages.pop() || '';
    for (const message of messages) {
      const line = message.split('\n').find(item => item.startsWith('data:'));
      if (!line) continue;
      const event = JSON.parse(line.slice(5).trim()) as AgentProgressEvent;
      if (event.type === 'final') finalResponse = event.response as unknown as AgentApiResponse;
      else onProgress?.(event);
    }
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    consume(decoder.decode(value, { stream: true }));
  }
  consume(decoder.decode());
  if (!finalResponse) throw new Error('Flux agentique terminé sans réponse finale.');
  return finalResponse;
}

export async function decideAgentAction(
  actionId: string,
  decision: 'approve' | 'reject',
  useAdmin = false
): Promise<AgentActionDecisionResponse> {
  const sendWithAdmin = useAdmin || hasAdminSession();
  const res = sendWithAdmin
    ? await adminFetch('/api/agent/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId, decision }),
      })
    : await fetch(resolveApiUrl('/api/agent/action'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId, decision }),
      });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
    throw new Error(err.error || `Erreur serveur (${res.status})`);
  }

  return await res.json();
}

export async function sendAgentMessage(
  prompt: string,
  history: Array<{ role: string; content: string }> = [],
  isAdmin = false
): Promise<AgentApiResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 120000);

  try {
    const res = isAdmin
      ? await adminFetch('/api/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, history, isAdmin: true }),
          signal: controller.signal,
        })
      : await fetch(resolveApiUrl('/api/agent'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, history, isAdmin: false }),
          signal: controller.signal,
        });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || `Erreur serveur (${res.status})`);
    }

    return await res.json();
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err instanceof AdminSessionError) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      throw new Error("Délai d'attente de l'agent dépassé (120s). Veuillez réessayer avec une question plus ciblée.");
    }
    throw err;
  }
}

export const chatAgentApi = {
  async chat(params: ChatApiParams): Promise<ChatApiResponse> {
    // Strip any sensitive keys - Server exclusively uses process.env keys
    const { prompt, history, provider, groqModel, openrouterModel, systemPrompt } = params as any;
    const res = await fetch(resolveApiUrl('/api/chat'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        history,
        provider,
        groqModel,
        openrouterModel,
        systemPrompt,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || `Erreur serveur (${res.status})`);
    }

    return await res.json();
  },

  async testOpenRouterConnection(
    apiKey?: string,
    model = 'meta-llama/llama-3.3-70b-instruct:free'
  ): Promise<{ ok: boolean; model?: string; latencyMs?: number; error?: string; reply?: string }> {
    const res = await adminFetch('/api/openrouter/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: apiKey?.trim() || undefined, model }),
    });

    return await res.json();
  },

  async testGroqConnection(
    apiKey?: string,
    model = 'openai/gpt-oss-120b'
  ): Promise<{ ok: boolean; model?: string; latencyMs?: number; error?: string; reply?: string }> {
    const res = await adminFetch('/api/groq/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: apiKey?.trim() || undefined, model }),
    });

    return await res.json();
  },

  async testGeminiConnection(
    apiKey?: string
  ): Promise<{ ok: boolean; model?: string; latencyMs?: number; error?: string; reply?: string }> {
    const res = await adminFetch('/api/gemini/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: apiKey?.trim() || undefined }),
    });

    return await res.json();
  },

  async genererIdees(params: {
    theme: string;
    count: number;
    style: string;
    styleDesc?: string;
    provider: string;
    groqModel?: string;
    openrouterModel?: string;
  }): Promise<string> {
    const { theme, count, style, styleDesc, provider, groqModel, openrouterModel } = params as any;
    const res = await fetch(resolveApiUrl('/api/idees'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        theme,
        count,
        style,
        styleDesc,
        provider,
        groqModel,
        openrouterModel,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Erreur génération idées' }));
      throw new Error(err.error || 'Erreur génération');
    }

    const data = await res.json();
    return data.text || '';
  },

  async traduire(params: {
    text: string;
    targetLang: string;
    provider: string;
    groqModel?: string;
    openrouterModel?: string;
  }): Promise<string> {
    const { text, targetLang, provider, groqModel, openrouterModel } = params as any;
    const res = await fetch(resolveApiUrl('/api/traduis'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        targetLang,
        provider,
        groqModel,
        openrouterModel,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Erreur traduction' }));
      throw new Error(err.error || 'Erreur traduction');
    }

    const data = await res.json();
    return data.text || '';
  },

  async corriger(params: {
    text: string;
    provider: string;
    groqModel?: string;
    openrouterModel?: string;
  }): Promise<string> {
    const { text, provider, groqModel, openrouterModel } = params as any;
    const res = await fetch(resolveApiUrl('/api/corrige'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        provider,
        groqModel,
        openrouterModel,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Erreur correction' }));
      throw new Error(err.error || 'Erreur correction');
    }

    const data = await res.json();
    return data.text || '';
  },

  async resumer(params: {
    text: string;
    provider: string;
    groqModel?: string;
    openrouterModel?: string;
  }): Promise<string> {
    const { text, provider, groqModel, openrouterModel } = params as any;
    const res = await fetch(resolveApiUrl('/api/resume'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        provider,
        groqModel,
        openrouterModel,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Erreur résumé' }));
      throw new Error(err.error || 'Erreur résumé');
    }

    const data = await res.json();
    return data.text || '';
  },

  async sendAgentMessage(
    prompt: string,
    history: Array<{ role: string; content: string }> = [],
    isAdmin = false
  ): Promise<AgentApiResponse> {
    return sendAgentMessage(prompt, history, isAdmin);
  },

  async callAgent(params: {
    prompt: string;
    history?: Array<{ role: string; content: string }>;
    systemPrompt?: string;
    isAdmin?: boolean;
  }): Promise<AgentApiResponse> {
    const useAdmin = Boolean(params.isAdmin);
    const res = useAdmin
      ? await adminFetch('/api/agent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...params, isAdmin: true }),
        })
      : await fetch(resolveApiUrl('/api/agent'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...params, isAdmin: false }),
        });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || `Erreur serveur (${res.status})`);
    }
    return await res.json();
  },

  async checkHealth(): Promise<{ ok: boolean }> {
    const res = await fetch(resolveApiUrl('/api/health'));
    if (!res.ok) return { ok: false };
    return await res.json();
  },

  async extractFileText(file: File): Promise<{
    name: string;
    type: string;
    size: number;
    text: string;
  }> {
    const buffer = await file.arrayBuffer();
    const res = await fetch(resolveApiUrl('/api/files/extract'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name),
      },
      body: buffer,
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || `Erreur extraction (${res.status})`);
    }

    return await res.json();
  },

  async synthesizeSpeech(
    text: string,
    voice = 'Kore',
    signal?: AbortSignal
  ): Promise<{ audioBase64: string; mimeType: string; voice: string; model: string }> {
    const res = await fetch(resolveApiUrl('/api/tts'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice }),
      signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.audioBase64) {
      throw new Error(data?.error || `Synthèse vocale indisponible (${res.status}).`);
    }
    return data;
  },
};
