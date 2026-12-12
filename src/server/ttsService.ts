import { GoogleGenAI } from '@google/genai';

export const ALLOWED_TTS_VOICES = ['Kore', 'Zephyr', 'Charon', 'Fenrir', 'Puck'] as const;
export type TtsVoiceName = (typeof ALLOWED_TTS_VOICES)[number];

export const DEFAULT_TTS_VOICE: TtsVoiceName = 'Kore';
export const TTS_MODEL_NAME = 'gemini-3.8-flash-lite-tts';
export const MAX_TTS_TEXT_CHARS = 2500;

let cachedTtsAi: GoogleGenAI | null = null;
let cachedTtsApiKey = '';

// Client v1beta dédié au TTS (requis pour speechMetadata et speechConfig sur SDK >= 3.0.0)
function getTtsAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    throw new Error('Variable GEMINI_API_KEY non configurée sur le serveur.');
  }
  if (!cachedTtsAi || cachedTtsApiKey !== apiKey) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedTtsApiKey = apiKey;
  }
  return cachedTtsAi;
}

export function resolveTtsVoice(rawVoice?: unknown): TtsVoiceName {
  if (typeof rawVoice !== 'string') return DEFAULT_TTS_VOICE;
  const trimmed = rawVoice.trim();
  if ((ALLOWED_TTS_VOICES as readonly string[]).includes(trimmed)) {
    return trimmed as TtsVoiceName;
  }
  return DEFAULT_TTS_VOICE;
}

export function sanitizeTextForSpeech(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';

  let cleaned = raw
    // Remplacer les blocs de code complets par une courte mention parlée
    .replace(/```[\s\S]*?```/g, ' Bloc de code. ')
    // Retirer le LaTeX en bloc ou inline tout en gardant une lecture fluide
    .replace(/\$\$[\s\S]*?\$\$/g, ' formule mathématique ')
    .replace(/\$([^$\n]+)\$/g, '$1')
    // Extraire le libellé des liens Markdown [texte](url)
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Retirer les URLs brutes trop longues à épeler
    .replace(/https?:\/\/\S+/gi, ' lien web ')
    // Retirer les marqueurs Markdown (#, *, _, `, >, ~) et séparateurs de tableaux
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\|/g, ', ')
    .replace(/[*_`~]/g, '')
    // Nettoyer les séparateurs horizontaux
    .replace(/^[-=_]{3,}$/gm, ' ')
    // Compactage des espaces et retours à la ligne
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .replace(/,\s*,/g, ',')
    .trim();

  if (cleaned.length > MAX_TTS_TEXT_CHARS) {
    cleaned = cleaned.slice(0, MAX_TTS_TEXT_CHARS).trimEnd();
    const lastPunct = Math.max(cleaned.lastIndexOf('.'), cleaned.lastIndexOf('!'), cleaned.lastIndexOf('?'));
    if (lastPunct > MAX_TTS_TEXT_CHARS * 0.65) {
      cleaned = cleaned.slice(0, lastPunct + 1);
    }
  }

  return cleaned;
}

export interface SynthesizeSpeechResult {
  audioBase64: string;
  mimeType: 'audio/wav';
  voice: TtsVoiceName;
  model: string;
  textLength: number;
}

export async function synthesizeSpeechWav(
  rawText: string,
  requestedVoice?: unknown
): Promise<SynthesizeSpeechResult> {
  const speechText = sanitizeTextForSpeech(rawText);
  if (!speechText) {
    throw new Error('Aucun texte lisible à synthétiser.');
  }

  const voice = resolveTtsVoice(requestedVoice);
  const ttsAi = getTtsAiClient();

  const response = await ttsAi.models.generateContent({
    model: TTS_MODEL_NAME,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: speechText,
            speechMetadata: {
              style: 'Natural, warm, articulate French AI assistant voice',
            },
          } as any,
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voice },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p: any) => p?.inlineData?.data);
  const base64Audio = audioPart?.inlineData?.data;

  if (!base64Audio || typeof base64Audio !== 'string') {
    throw new Error('Le moteur vocal Gemini n’a renvoyé aucun flux audio.');
  }

  return {
    audioBase64: base64Audio,
    mimeType: 'audio/wav',
    voice,
    model: TTS_MODEL_NAME,
    textLength: speechText.length,
  };
}

export interface AutoSpeakDirective {
  enabled: boolean;
  text?: string;
  voice?: TtsVoiceName;
}

export function extractAutoSpeakFromTurn(
  rawText: string,
  toolTrace: Array<{ tool?: string; args?: any; status?: string }> = []
): { cleanText: string; autoSpeak?: AutoSpeakDirective } {
  const input = typeof rawText === 'string' ? rawText : '';
  let taggedVoice: TtsVoiceName | undefined;
  let hasTag = false;

  const cleanText = input
    .replace(/\[\[SPEAK(?::([A-Za-z]+))?\]\]/gi, (_match, v) => {
      hasTag = true;
      if (typeof v === 'string' && v.trim()) {
        const candidate = v.trim();
        if ((ALLOWED_TTS_VOICES as readonly string[]).includes(candidate)) {
          taggedVoice = candidate as TtsVoiceName;
        }
      }
      return '';
    })
    .trim();

  const speakToolCall = [...(toolTrace || [])]
    .reverse()
    .find(t => t?.tool === 'speak_aloud' && t?.status === 'success' && typeof t?.args?.text === 'string');

  if (!hasTag && !speakToolCall) {
    return { cleanText };
  }

  const toolText = speakToolCall ? String(speakToolCall.args.text || '').trim() : '';
  const rawToolVoice = speakToolCall?.args?.voice;
  const toolVoice =
    typeof rawToolVoice === 'string' && (ALLOWED_TTS_VOICES as readonly string[]).includes(rawToolVoice.trim())
      ? (rawToolVoice.trim() as TtsVoiceName)
      : undefined;

  return {
    cleanText,
    autoSpeak: {
      enabled: true,
      text: toolText || cleanText,
      voice: toolVoice || taggedVoice,
    },
  };
}
