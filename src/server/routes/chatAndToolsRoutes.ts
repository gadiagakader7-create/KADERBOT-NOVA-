import type { Express } from 'express';
import { synthesizeSpeechWav } from '../../domains/action/server';
import { executeChatAction } from '../../domains/pipeline/server';

export interface ChatAndToolsRouteDeps {
  callGeminiWithFallback: (...args: any[]) => Promise<{ text: string; model: string }>;
  callGroqWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  callOpenRouterWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  defaultSystemPrompt: string;
  checkTtsRateLimit?: (req: any) => boolean;
}

export function registerChatAndToolsRoutes(app: Express, deps: ChatAndToolsRouteDeps): void {
  const {
    callGeminiWithFallback,
    callGroqWithFallback,
    callOpenRouterWithFallback,
    defaultSystemPrompt,
    checkTtsRateLimit,
  } = deps;

  // Endpoint de santé / ping de maintien d'activité (Render cron)
  app.get('/api/health', (_req, res) => {
    return res.json({ ok: true });
  });

  // 1. Chat endpoint (Exclusively uses process.env.GEMINI_API_KEY, process.env.GROQ_API_KEY, process.env.OPENROUTER_API_KEY)
  app.post('/api/chat', async (req, res) => {
    try {
      const {
        prompt,
        history = [],
        provider = 'gemini',
        groqModel = 'openai/gpt-oss-120b',
        openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free',
        systemPrompt = defaultSystemPrompt,
      } = req.body;

      if (!prompt) {
        return res.status(400).json({ error: 'Prompt requis' });
      }

      const result = await executeChatAction(
        { prompt, history, provider, groqModel, openrouterModel, systemPrompt },
        {
          callGeminiWithFallback,
          callGroqWithFallback,
          callOpenRouterWithFallback,
          defaultSystemPrompt,
        }
      );
      return res.json(result);
    } catch (error: any) {
      console.error('Erreur /api/chat:', error);
      return res.status(500).json({ error: error.message || 'Erreur serveur XHYBRIS Nova' });
    }
  });

  // 2. Ideas Generator endpoint (Exclusively server env keys)
  app.post('/api/idees', async (req, res) => {
    try {
      const {
        theme,
        count = 5,
        style = 'creatif',
        styleDesc = '',
        provider = 'gemini',
        groqModel = 'openai/gpt-oss-120b',
        openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free',
      } = req.body;

      const prompt = `Génère exactement ${count} idées courtes sur le thème : "${theme}". Style demandé: ${styleDesc || style}. Format obligatoire : une idée par ligne, numérotée de 1 à ${count}. Pas d'introduction ni de conclusion.`;

      if (provider === 'openrouter' && process.env.OPENROUTER_API_KEY) {
        try {
          const { text } = await callOpenRouterWithFallback(
            prompt,
            "Tu es un générateur d'idées créatif et concis.",
            process.env.OPENROUTER_API_KEY,
            openrouterModel
          );
          return res.json({ text });
        } catch {
          console.warn('OpenRouter idees failed, falling back to Gemini');
        }
      }

      if (provider === 'groq' && process.env.GROQ_API_KEY) {
        try {
          const { text } = await callGroqWithFallback(
            prompt,
            "Tu es un générateur d'idées créatif et concis.",
            process.env.GROQ_API_KEY,
            groqModel
          );
          return res.json({ text });
        } catch {
          console.warn('Groq idees failed, falling back to Gemini');
        }
      }

      const geminiRes = await callGeminiWithFallback(prompt, "Tu es un générateur d'idées créatif et percutant.");
      return res.json({ text: geminiRes.text });
    } catch (error: any) {
      console.error('Erreur /api/idees:', error);
      return res.status(500).json({ error: error.message });
    }
  });

  // 3. Translation endpoint (Exclusively server env keys)
  app.post('/api/traduis', async (req, res) => {
    try {
      const {
        text,
        targetLang,
        provider = 'gemini',
        groqModel = 'openai/gpt-oss-120b',
        openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free',
      } = req.body;
      const prompt = `Traduis le texte suivant en ${targetLang}. Réponds UNIQUEMENT par la traduction exacte, sans commentaire, guillemets ni introduction:\n\n${text}`;

      if (provider === 'openrouter' && process.env.OPENROUTER_API_KEY) {
        try {
          const { text: result } = await callOpenRouterWithFallback(
            prompt,
            'Tu es un traducteur professionnel expert.',
            process.env.OPENROUTER_API_KEY,
            openrouterModel
          );
          return res.json({ text: result });
        } catch {
          console.warn('OpenRouter traduis failed, falling back to Gemini');
        }
      }

      if (provider === 'groq' && process.env.GROQ_API_KEY) {
        try {
          const { text: result } = await callGroqWithFallback(
            prompt,
            'Tu es un traducteur professionnel expert.',
            process.env.GROQ_API_KEY,
            groqModel
          );
          return res.json({ text: result });
        } catch {
          console.warn('Groq traduis failed, falling back to Gemini');
        }
      }

      const geminiRes = await callGeminiWithFallback(
        prompt,
        'Tu es un traducteur polyglotte de précision. Tu retournes exclusivement le texte traduit.'
      );
      return res.json({ text: geminiRes.text });
    } catch (error: any) {
      console.error('Erreur /api/traduis:', error);
      return res.status(500).json({ error: error.message });
    }
  });

  // 4. Corrector endpoint (Exclusively server env keys)
  app.post('/api/corrige', async (req, res) => {
    try {
      const {
        text,
        provider = 'gemini',
        groqModel = 'openai/gpt-oss-120b',
        openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free',
      } = req.body;
      const prompt = `Corrige les fautes d'orthographe, de grammaire et de ponctuation du texte suivant en gardant le sens et le ton. Réponds uniquement par le texte corrigé:\n\n${text}`;

      if (provider === 'openrouter' && process.env.OPENROUTER_API_KEY) {
        try {
          const { text: result } = await callOpenRouterWithFallback(
            prompt,
            'Tu es un correcteur professionnel.',
            process.env.OPENROUTER_API_KEY,
            openrouterModel
          );
          return res.json({ text: result });
        } catch {
          console.warn('OpenRouter corrige failed, falling back to Gemini');
        }
      }

      if (provider === 'groq' && process.env.GROQ_API_KEY) {
        try {
          const { text: result } = await callGroqWithFallback(
            prompt,
            'Tu es un correcteur professionnel.',
            process.env.GROQ_API_KEY,
            groqModel
          );
          return res.json({ text: result });
        } catch {
          console.warn('Groq corrige failed, falling back to Gemini');
        }
      }

      const geminiRes = await callGeminiWithFallback(
        prompt,
        'Tu es un correcteur linguistique d’élite. Tu renvoies exclusivement le texte corrigé.'
      );
      return res.json({ text: geminiRes.text });
    } catch (error: any) {
      console.error('Erreur /api/corrige:', error);
      return res.status(500).json({ error: error.message });
    }
  });

  // 5. Summarizer endpoint (Exclusively server env keys)
  app.post('/api/resume', async (req, res) => {
    try {
      const {
        text,
        provider = 'gemini',
        groqModel = 'openai/gpt-oss-120b',
        openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free',
      } = req.body;
      const prompt = `Résume le texte suivant en 2 à 3 phrases claires, précises et directes. Réponds uniquement par le résumé:\n\n${text}`;

      if (provider === 'openrouter' && process.env.OPENROUTER_API_KEY) {
        try {
          const { text: result } = await callOpenRouterWithFallback(
            prompt,
            'Tu es un expert en synthèse documentaire.',
            process.env.OPENROUTER_API_KEY,
            openrouterModel
          );
          return res.json({ text: result });
        } catch {
          console.warn('OpenRouter resume failed, falling back to Gemini');
        }
      }

      if (provider === 'groq' && process.env.GROQ_API_KEY) {
        try {
          const { text: result } = await callGroqWithFallback(
            prompt,
            'Tu es un expert en synthèse documentaire.',
            process.env.GROQ_API_KEY,
            groqModel
          );
          return res.json({ text: result });
        } catch {
          console.warn('Groq resume failed, falling back to Gemini');
        }
      }

      const geminiRes = await callGeminiWithFallback(
        prompt,
        'Tu es un synthétiseur d’informations. Rédige un résumé dense et limpide.'
      );
      return res.json({ text: geminiRes.text });
    } catch (error: any) {
      console.error('Erreur /api/resume:', error);
      return res.status(500).json({ error: error.message });
    }
  });

  // 8. Synthèse vocale neuronale (Gemini TTS)
  app.post('/api/tts', async (req, res) => {
    if (checkTtsRateLimit && !checkTtsRateLimit(req)) {
      return res.status(429).json({ error: 'Trop de requêtes vocales, réessayez dans une minute.' });
    }

    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      if (!rawText) {
        return res.status(400).json({ error: 'Texte requis pour la synthèse vocale.' });
      }
      if (rawText.length > 8000) {
        return res.status(400).json({ error: 'Texte trop long pour une lecture vocale unique.' });
      }

      const result = await synthesizeSpeechWav(rawText, body.voice);
      return res.json({
        ok: true,
        audioBase64: result.audioBase64,
        mimeType: result.mimeType,
        voice: result.voice,
        model: result.model,
      });
    } catch (err: any) {
      const message = err?.message || 'Erreur lors de la synthèse vocale.';
      console.error('Erreur /api/tts:', message);
      const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
      return res.status(status).json({ error: message });
    }
  });
}
