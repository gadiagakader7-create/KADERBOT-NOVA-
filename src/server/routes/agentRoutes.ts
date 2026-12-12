import type { Express, RequestHandler } from 'express';
import type { PendingAgentAction } from '../../types/agent';
import {
  ADMIN_TOOLS,
  PUBLIC_TOOLS,
  TOOL_POLICIES,
  type ModelRouterDeps,
} from '../../domains/action/server';
import {
  executeAgentAction,
  executeAgentStreamAction,
} from '../../domains/pipeline/server';

type AgentActionLog = Record<string, unknown>;

export interface AgentRouteDeps {
  callGeminiWithFallback: (...args: any[]) => Promise<{ text: string; model: string }>;
  callGroqWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  callOpenRouterWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  defaultSystemPrompt: string;
  agentSystemPrompt: string;
  requireAdmin: RequestHandler;
  checkAgentRateLimit: (req: any) => boolean;
  classifyIntentWithRouter: (...args: any[]) => Promise<'CHAT' | 'AGENT'>;
  runAgentLoop: (...args: any[]) => Promise<any>;
  modelRouterDeps: ModelRouterDeps;
  actionLogFile: string;
  readJsonArray: <T>(file: string) => T[];
  appendActionLog: (...args: any[]) => void;
  pendingAgentActions: Map<string, PendingAgentAction>;
  toolImplementations: Record<string, (args: any) => Promise<string>>;
  validateToolArguments: (tool: string, args: Record<string, unknown>) => string | null;
}

export function registerAgentRoutes(app: Express, deps: AgentRouteDeps): void {
  const {
    callGeminiWithFallback,
    callGroqWithFallback,
    callOpenRouterWithFallback,
    defaultSystemPrompt,
    agentSystemPrompt,
    requireAdmin,
    checkAgentRateLimit,
    classifyIntentWithRouter,
    runAgentLoop,
    modelRouterDeps,
    actionLogFile,
    readJsonArray,
    appendActionLog,
    pendingAgentActions,
    toolImplementations,
    validateToolArguments,
  } = deps;

  app.get('/api/agent/logs', requireAdmin, (_req, res) => {
    return res.json({ logs: readJsonArray<AgentActionLog>(actionLogFile).slice(-200).reverse() });
  });

  // === ENDPOINT /api/agent ===
  app.post('/api/agent', async (req, res) => {
    if (!checkAgentRateLimit(req)) {
      return res.status(429).json({ error: 'Limite atteinte : maximum 10 requêtes agentiques par minute.' });
    }
    try {
      const { prompt, history = [], systemPrompt, isAdmin = false } = req.body;
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'Prompt requis' });
      }

      let isAdminAuthenticated = false;
      if (isAdmin === true) {
        requireAdmin(req, res, () => {
          isAdminAuthenticated = true;
        });
        if (!isAdminAuthenticated) {
          return;
        }
      }

      const result = await executeAgentAction(
        { prompt, history, systemPrompt, isAdminAuthenticated },
        {
          callGeminiWithFallback,
          callGroqWithFallback,
          callOpenRouterWithFallback,
          defaultSystemPrompt,
          agentSystemPrompt,
          classifyIntentWithRouter,
          runAgentLoop,
          modelRouterDeps,
          adminTools: ADMIN_TOOLS,
          publicTools: PUBLIC_TOOLS,
        }
      );
      return res.json(result);
    } catch (err: any) {
      console.error('Erreur critique /api/agent (tous les maillons ont échoué):', err);
      return res.status(500).json({ error: err.message || 'Erreur interne de l’agent' });
    }
  });

  // Flux SSE des étapes réellement exécutées par la boucle ReAct.
  app.post('/api/agent/stream', async (req, res) => {
    if (!checkAgentRateLimit(req)) {
      return res.status(429).json({ error: 'Limite atteinte : maximum 10 requêtes agentiques par minute.' });
    }
    const { prompt, history = [], systemPrompt, isAdmin = false } = req.body || {};
    if (!prompt || typeof prompt !== 'string') return res.status(400).json({ error: 'Prompt requis' });

    let isAdminAuthenticated = false;
    if (isAdmin === true) {
      requireAdmin(req, res, () => {
        isAdminAuthenticated = true;
      });
      if (!isAdminAuthenticated) return;
    }

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();
    const send = (event: unknown) => {
      if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    try {
      await executeAgentStreamAction(
        { prompt, history, systemPrompt, isAdminAuthenticated },
        {
          agentSystemPrompt,
          runAgentLoop,
          modelRouterDeps,
          adminTools: ADMIN_TOOLS,
          publicTools: PUBLIC_TOOLS,
        },
        event => send(event)
      );
    } catch (err: any) {
      send({ type: 'error', error: err.message || 'Erreur interne de l’agent' });
    } finally {
      res.end();
    }
  });

  // Décision explicite de l’utilisateur pour une action suspendue par la policy.
  app.post('/api/agent/action', async (req, res) => {
    const { actionId, decision } = req.body || {};
    if (typeof actionId !== 'string' || !['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'actionId et décision valide requis.' });
    }

    const action = pendingAgentActions.get(actionId);
    if (!action) return res.status(404).json({ error: 'Action introuvable ou déjà traitée.' });

    if (TOOL_POLICIES[action.tool]?.adminOnly) {
      let isAdminAuthenticated = false;
      requireAdmin(req, res, () => {
        isAdminAuthenticated = true;
      });
      if (!isAdminAuthenticated) {
        return;
      }
    }

    pendingAgentActions.delete(actionId);
    if (Date.parse(action.expiresAt) <= Date.now()) {
      appendActionLog({ tool: action.tool, args: action.args, status: 'expired', message: 'Confirmation expirée.' });
      return res.status(410).json({ error: 'Cette demande de confirmation a expiré.' });
    }

    if (decision === 'reject') {
      appendActionLog({ tool: action.tool, args: action.args, status: 'rejected', message: 'Refusée par l’utilisateur.' });
      return res.json({
        ok: true,
        text: `Action refusée : ${action.summary}`,
        provider: 'policy',
        toolTrace: [{ tool: action.tool, args: action.args, status: 'error', errorMsg: 'Refusée par l’utilisateur.' }],
      });
    }

    try {
      const handler = toolImplementations[action.tool];
      if (typeof handler !== 'function') {
        return res.status(409).json({ error: `L’outil ${action.tool} n’est pas encore disponible.` });
      }
      const validationError = validateToolArguments(action.tool, action.args);
      if (validationError) return res.status(400).json({ error: validationError });
      const result = await handler(action.args);
      appendActionLog({ tool: action.tool, args: action.args, status: 'success', message: result });
      return res.json({
        ok: true,
        text: result,
        provider: 'policy',
        toolTrace: [{ tool: action.tool, args: action.args, status: 'success', resultSnippet: result.replace(/\s+/g, ' ').slice(0, 120) }],
      });
    } catch (err: any) {
      appendActionLog({ tool: action.tool, args: action.args, status: 'error', message: err.message || 'Échec de l’exécution.' });
      return res.status(500).json({ error: err.message || 'Échec de l’exécution de l’action.' });
    }
  });
}
