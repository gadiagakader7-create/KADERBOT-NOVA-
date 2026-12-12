import { TtsVoiceName } from '../../types/kaderbot';
import { apiService } from '../../services/apiService';

export type TtsPlaybackStatus = 'idle' | 'loading' | 'playing';

export interface TtsPlaybackState {
  status: TtsPlaybackStatus;
  messageId: string | null;
  error: string | null;
}

export const DEFAULT_TTS_VOICE: TtsVoiceName = 'Kore';

export const TTS_VOICE_OPTIONS: Array<{ id: TtsVoiceName; label: string }> = [
  { id: 'Kore', label: 'Kore — Féminine claire & naturelle (Défaut)' },
  { id: 'Zephyr', label: 'Zephyr — Féminine douce & fluide' },
  { id: 'Charon', label: 'Charon — Masculine posée & grave' },
  { id: 'Fenrir', label: 'Fenrir — Masculine dynamique' },
  { id: 'Puck', label: 'Puck — Voix expressive & vive' },
];

const MAX_CACHE_ITEMS = 24;
const audioUrlCache = new Map<string, string>();
const listeners = new Set<(state: TtsPlaybackState) => void>();

let currentState: TtsPlaybackState = {
  status: 'idle',
  messageId: null,
  error: null,
};

let playbackToken = 0;
let activeController: AbortController | null = null;
let activeAudio: HTMLAudioElement | null = null;

function notify(next: TtsPlaybackState): void {
  currentState = next;
  listeners.forEach(listener => listener(currentState));
}

export function getTtsPlaybackState(): TtsPlaybackState {
  return currentState;
}

export function subscribeTtsPlayback(listener: (state: TtsPlaybackState) => void): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function prepareTextForSpeech(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/```[\s\S]*?```/g, ' Bloc de code. ')
    .replace(/\$\$[\s\S]*?\$\$/g, ' formule mathématique ')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' lien web ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/\|/g, ', ')
    .replace(/[*_`~]/g, '')
    .replace(/^[-=_]{3,}$/gm, ' ')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .replace(/,\s*,/g, ',')
    .trim();
}

function cacheAudioUrl(key: string, url: string): void {
  if (audioUrlCache.has(key)) {
    const prev = audioUrlCache.get(key)!;
    if (prev !== url) URL.revokeObjectURL(prev);
    audioUrlCache.delete(key);
  }
  audioUrlCache.set(key, url);
  while (audioUrlCache.size > MAX_CACHE_ITEMS) {
    const oldestKey = audioUrlCache.keys().next().value;
    if (!oldestKey) break;
    const oldestUrl = audioUrlCache.get(oldestKey);
    audioUrlCache.delete(oldestKey);
    if (oldestUrl) URL.revokeObjectURL(oldestUrl);
  }
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

function playLocalBrowserSpeechFallback(
  text: string,
  messageId: string,
  voice: TtsVoiceName,
  token: number
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    utterance.rate = 1.02;

    const voices = window.speechSynthesis.getVoices();
    const frVoices = voices.filter(v => v.lang.toLowerCase().startsWith('fr'));
    if (frVoices.length > 0) {
      const preferFemale = voice === 'Kore' || voice === 'Zephyr';
      const preferred = frVoices.find(v =>
        preferFemale
          ? /female|femme|amelie|amélie|marie|julie|hortense|denise|claire|celine|céline|sylvie/i.test(v.name)
          : /male|homme|thomas|paul|henri|nicolas|daniel/i.test(v.name)
      );
      utterance.voice = preferred || frVoices[0];
    }

    utterance.onstart = () => {
      if (token === playbackToken) {
        notify({ status: 'playing', messageId, error: null });
      }
    };
    utterance.onend = () => {
      if (token === playbackToken) {
        notify({ status: 'idle', messageId: null, error: null });
      }
    };
    utterance.onerror = () => {
      if (token === playbackToken) {
        notify({ status: 'idle', messageId: null, error: null });
      }
    };

    notify({ status: 'playing', messageId, error: null });
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

async function playAudioElement(url: string, messageId: string, token: number): Promise<void> {
  if (token !== playbackToken) return;

  const audio = new Audio(url);
  activeAudio = audio;

  audio.onended = () => {
    if (activeAudio === audio) activeAudio = null;
    if (token === playbackToken) {
      notify({ status: 'idle', messageId: null, error: null });
    }
  };
  audio.onerror = () => {
    if (activeAudio === audio) activeAudio = null;
    if (token === playbackToken) {
      notify({ status: 'idle', messageId: null, error: 'Impossible de lire le fichier audio.' });
    }
  };

  notify({ status: 'playing', messageId, error: null });
  await audio.play();
}

export function stopTtsSpeech(): void {
  playbackToken += 1;

  if (activeController) {
    activeController.abort();
    activeController = null;
  }
  if (activeAudio) {
    try {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {}
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }

  if (currentState.status !== 'idle' || currentState.messageId !== null || currentState.error !== null) {
    notify({ status: 'idle', messageId: null, error: null });
  }
}

export async function playTtsSpeech(options: {
  messageId: string;
  text: string;
  voice?: TtsVoiceName;
  allowFallback?: boolean;
  preferLocalOnly?: boolean;
}): Promise<void> {
  const {
    messageId,
    text,
    voice = DEFAULT_TTS_VOICE,
    allowFallback = true,
    preferLocalOnly = false,
  } = options;

  const cleanText = prepareTextForSpeech(text);
  if (!cleanText) return;

  stopTtsSpeech();
  const token = ++playbackToken;

  if (preferLocalOnly || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    if (allowFallback) {
      const started = playLocalBrowserSpeechFallback(cleanText, messageId, voice, token);
      if (!started && token === playbackToken) {
        notify({ status: 'idle', messageId: null, error: 'Synthèse vocale indisponible hors-ligne.' });
      }
    }
    return;
  }

  const cacheKey = `${voice}:${cleanText}`;
  const cachedUrl = audioUrlCache.get(cacheKey);
  if (cachedUrl) {
    try {
      await playAudioElement(cachedUrl, messageId, token);
      return;
    } catch {
      audioUrlCache.delete(cacheKey);
    }
  }

  const controller = new AbortController();
  activeController = controller;
  notify({ status: 'loading', messageId, error: null });

  try {
    const result = await apiService.synthesizeSpeech(cleanText, voice, controller.signal);
    if (token !== playbackToken) return;
    if (activeController === controller) activeController = null;

    const objectUrl = base64ToBlobUrl(result.audioBase64, result.mimeType || 'audio/wav');
    cacheAudioUrl(cacheKey, objectUrl);
    await playAudioElement(objectUrl, messageId, token);
  } catch (err: any) {
    if (activeController === controller) activeController = null;
    if (token !== playbackToken || err?.name === 'AbortError') return;

    if (allowFallback && playLocalBrowserSpeechFallback(cleanText, messageId, voice, token)) {
      return;
    }

    notify({
      status: 'idle',
      messageId: null,
      error: err?.message || 'Erreur de lecture vocale.',
    });
  }
}
