import type { Express, RequestHandler } from 'express';

export interface ProviderTestRouteDeps {
  requireAdmin: RequestHandler;
  callGeminiWithFallback: (...args: any[]) => Promise<{ text: string; model: string }>;
  resolveGroqModel: (model: string) => string;
  resolveOpenRouterModel: (model: string) => string;
}

export function registerProviderTestRoutes(app: Express, deps: ProviderTestRouteDeps): void {
  const { requireAdmin, callGeminiWithFallback, resolveGroqModel, resolveOpenRouterModel } = deps;

  // 0. Gemini Connection Tester Endpoint (Uses process.env.GEMINI_API_KEY explicitly)
  app.post('/api/gemini/test', requireAdmin, async (req, res) => {
    try {
      const keyToUse = process.env.GEMINI_API_KEY?.trim() || req.body?.apiKey?.trim();
      if (!keyToUse) {
        return res.status(400).json({
          ok: false,
          error: 'Aucune variable GEMINI_API_KEY configurée sur le serveur.',
        });
      }

      const start = Date.now();
      const result = await callGeminiWithFallback('Réponds en un seul mot: "Connecté".');
      const latencyMs = Date.now() - start;

      return res.json({
        ok: true,
        model: result.model,
        latencyMs,
        reply: result.text?.trim() || 'Connecté',
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 0.1 Groq Connection & Model Tester Endpoint (Uses process.env.GROQ_API_KEY exclusively)
  app.post('/api/groq/test', requireAdmin, async (req, res) => {
    try {
      const keyToUse = process.env.GROQ_API_KEY || req.body?.apiKey;
      const model = req.body?.model || 'openai/gpt-oss-120b';

      if (!keyToUse) {
        return res.status(400).json({
          ok: false,
          error: 'Aucune variable GROQ_API_KEY configurée sur le serveur.',
        });
      }

      const resolvedModel = resolveGroqModel(model);
      const start = Date.now();

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyToUse.trim()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: resolvedModel,
          messages: [{ role: 'user', content: 'Réponds en un seul mot: "Connecté".' }],
          max_tokens: 20,
        }),
      });

      const latencyMs = Date.now() - start;

      if (response.ok) {
        const data = await response.json();
        const reply = data.choices?.[0]?.message?.content?.trim() || 'Connecté';
        return res.json({
          ok: true,
          model: resolvedModel,
          latencyMs,
          reply,
        });
      }

      const errData = await response.json().catch(() => null);
      const errMsg = errData?.error?.message || `Erreur HTTP ${response.status}`;
      return res.status(response.status).json({
        ok: false,
        status: response.status,
        error: errMsg,
        model: resolvedModel,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 0.2 OpenRouter Connection & Model Tester Endpoint (Uses process.env.OPENROUTER_API_KEY exclusively)
  app.post('/api/openrouter/test', requireAdmin, async (req, res) => {
    try {
      const keyToUse = process.env.OPENROUTER_API_KEY || req.body?.apiKey;
      const model = req.body?.model || 'meta-llama/llama-3.3-70b-instruct:free';

      if (!keyToUse) {
        return res.status(400).json({
          ok: false,
          error: 'Aucune variable OPENROUTER_API_KEY configurée sur le serveur.',
        });
      }

      const resolvedModel = resolveOpenRouterModel(model);
      const start = Date.now();

      const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${keyToUse.trim()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://kaderbot.app',
          'X-Title': 'XHYBRIS Nova',
        },
        body: JSON.stringify({
          model: resolvedModel,
          messages: [{ role: 'user', content: 'Réponds en un seul mot: "Connecté".' }],
          max_tokens: 20,
        }),
      });

      const latencyMs = Date.now() - start;

      if (response.ok) {
        const data = await response.json();
        const reply = data.choices?.[0]?.message?.content?.trim() || 'Connecté';
        return res.json({
          ok: true,
          model: resolvedModel,
          latencyMs,
          reply,
        });
      }

      const errData = await response.json().catch(() => null);
      const errMsg = errData?.error?.message || `Erreur HTTP ${response.status}`;
      return res.status(response.status).json({
        ok: false,
        status: response.status,
        error: errMsg,
        model: resolvedModel,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });
}
