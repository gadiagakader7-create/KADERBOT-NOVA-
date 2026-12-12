import { useState, useEffect, useRef } from 'react';
import { AppConfig, ChatMessage, ChatThread, LibraryDoc, TtsVoiceName } from '../types/kaderbot';
import { DEFAULT_TTS_VOICE, playTtsSpeech, stopTtsSpeech } from '../domains/action';

export function useChatThreads(config: AppConfig) {
  const [activeDocIds, setActiveDocIds] = useState<string[]>([]);

  const [threads, setThreads] = useState<ChatThread[]>(() => {
    const saved = localStorage.getItem('kaderbot_chat_threads');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error('Erreur lecture threads:', e);
      }
    }
    return [];
  });

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    localStorage.setItem('kaderbot_chat_threads', JSON.stringify(threads));
  }, [threads]);

  const addBotMessage = (
    text: string,
    meta?: ChatMessage['meta'],
    speechTrigger?: { text?: string; voice?: TtsVoiceName }
  ) => {
    const cleanText = (text || '').trim() || 'Je suis à votre écoute.';

    const newMsg: ChatMessage = {
      id: `kb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      author: 'KB',
      text: cleanText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAtMs: Date.now(),
      meta,
      isNew: true,
    };
    setMessages(prev => [...prev, newMsg]);

    const currentThreadId = activeThreadIdRef.current;
    if (currentThreadId) {
      setThreads(prev =>
        prev.map(t =>
          t.id === currentThreadId
            ? { ...t, updatedAt: new Date().toISOString(), messages: [...t.messages, { ...newMsg, isNew: false }] }
            : t
        )
      );
    }

    if (config.soundEnabled || Boolean(speechTrigger)) {
      const spokenText = (speechTrigger?.text || '').trim() || cleanText;
      const spokenVoice = speechTrigger?.voice || config.ttsVoice || DEFAULT_TTS_VOICE;
      void playTtsSpeech({
        messageId: newMsg.id,
        text: spokenText,
        voice: spokenVoice,
        allowFallback: true,
        preferLocalOnly: config.provider === 'local_only',
      });
    }
  };

  const handleMessageAnimationComplete = (id: string) => {
    setMessages(prev => prev.map(m => (m.id === id ? { ...m, isNew: false } : m)));
  };

  const syncActiveDocsToThread = (nextIds: string[]) => {
    const currentThreadId = activeThreadIdRef.current;
    if (!currentThreadId) return;
    setThreads(prev =>
      prev.map(t => (t.id === currentThreadId ? { ...t, docIds: nextIds } : t))
    );
  };

  const handleToggleDoc = (id: string): { ok: boolean; error?: string } => {
    if (activeDocIds.includes(id)) {
      const next = activeDocIds.filter(docId => docId !== id);
      setActiveDocIds(next);
      syncActiveDocsToThread(next);
      return { ok: true };
    }
    if (activeDocIds.length >= 3) {
      return { ok: false, error: "Maximum 3 documents activés. Désactive-en un d'abord." };
    }
    const next = [...activeDocIds, id];
    setActiveDocIds(next);
    syncActiveDocsToThread(next);
    return { ok: true };
  };

  const handleDocDeleted = (id: string) => {
    if (activeDocIds.includes(id)) {
      const next = activeDocIds.filter(docId => docId !== id);
      setActiveDocIds(next);
    }
    setThreads(prev =>
      prev.map(t =>
        t.docIds && t.docIds.includes(id)
          ? { ...t, docIds: t.docIds.filter(docId => docId !== id) }
          : t
      )
    );
  };

  const handleAttachFileAdded = (doc: LibraryDoc): { ok: boolean; error?: string } => {
    if (activeDocIds.includes(doc.id)) {
      return { ok: true };
    }
    if (activeDocIds.length >= 3) {
      return { ok: false, error: "Maximum 3 documents activés. Désactive-en un d'abord." };
    }
    const next = [...activeDocIds, doc.id];
    setActiveDocIds(next);
    syncActiveDocsToThread(next);
    addBotMessage(`📄 ${doc.name} ajouté et activé.`, { source: 'systeme' });
    return { ok: true };
  };

  const handleSelectThread = (threadId: string) => {
    const target = threads.find(t => t.id === threadId);
    if (!target) return;
    stopTtsSpeech();
    activeThreadIdRef.current = target.id;
    setActiveThreadId(target.id);
    setActiveDocIds(target.docIds ? [...target.docIds] : []);
    setMessages(
      target.messages && target.messages.length > 0
        ? target.messages.map(m => ({ ...m, isNew: false }))
        : []
    );
  };

  const handleNewThread = () => {
    stopTtsSpeech();
    activeThreadIdRef.current = null;
    setActiveThreadId(null);
    setActiveDocIds([]);
    setMessages([]);
  };

  const handleDeleteThread = (threadId: string) => {
    setThreads(prev => prev.filter(t => t.id !== threadId));
    if (activeThreadIdRef.current === threadId) {
      handleNewThread();
    }
  };

  const handleRenameThread = (threadId: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    setThreads(prev =>
      prev.map(t =>
        t.id === threadId ? { ...t, title: trimmed, updatedAt: new Date().toISOString() } : t
      )
    );
  };

  const resetActiveThreadState = () => {
    activeThreadIdRef.current = null;
    setActiveThreadId(null);
    setActiveDocIds([]);
    setMessages([]);
  };

  return {
    threads,
    setThreads,
    activeThreadId,
    setActiveThreadId,
    activeThreadIdRef,
    messages,
    setMessages,
    activeDocIds,
    setActiveDocIds,
    addBotMessage,
    handleMessageAnimationComplete,
    handleToggleDoc,
    handleDocDeleted,
    handleAttachFileAdded,
    handleSelectThread,
    handleNewThread,
    handleDeleteThread,
    handleRenameThread,
    resetActiveThreadState,
  };
}
