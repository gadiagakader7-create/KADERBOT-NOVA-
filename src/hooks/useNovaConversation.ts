import React, { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  AppConfig,
  ChatMessage,
  ChatThread,
  LinksStore,
  MemoryStore,
  RulesStore,
  SynonymsStore,
  ToolExecutionTrace,
  TtsVoiceName,
} from '../types/kaderbot';
import {
  apprendreDeLLM,
  obtenirVecteur,
  addNote,
  processTurnLayeredMemory,
  upsertLongTermMemoryLocal,
  resolveLocalOnlyCognition,
} from '../domains/cognition';
import { runNovaPipeline } from '../domains/pipeline';
import { AdminSessionError, decideAgentAction } from '../services/apiService';

interface UseNovaConversationOptions {
  config: AppConfig;
  setConfig: React.Dispatch<React.SetStateAction<AppConfig>>;
  isAdmin: boolean;
  threads: ChatThread[];
  setThreads: React.Dispatch<React.SetStateAction<ChatThread[]>>;
  activeThreadIdRef: React.MutableRefObject<string | null>;
  setActiveThreadId: React.Dispatch<React.SetStateAction<string | null>>;
  activeDocIds: string[];
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  memoire: MemoryStore;
  setMemoire: React.Dispatch<React.SetStateAction<MemoryStore>>;
  regles: RulesStore;
  setRegles: React.Dispatch<React.SetStateAction<RulesStore>>;
  liens: LinksStore;
  synonymes: SynonymsStore;
  contexte: string[];
  setContexte: React.Dispatch<React.SetStateAction<string[]>>;
  sessions: string[];
  modifiedIdentityTermsRef: React.MutableRefObject<Set<string>>;
  lastIdentityUpdatedAtRef: React.MutableRefObject<number>;
  addBotMessage: (
    text: string,
    meta?: ChatMessage['meta'],
    speechTrigger?: { text?: string; voice?: TtsVoiceName }
  ) => void;
  handleCreateSession: (name: string) => void;
  handleAddLink: (source: string, target: string) => void;
  handleDeleteLink: (source: string, target: string) => void;
  handleAddRule: (
    quant: 'tous' | 'aucun' | 'certains',
    sujet: string,
    prop: string,
    poids?: number
  ) => void;
  handleAdjustWeight: (sujet: string, delta: number) => void;
  setDernieresIdees: React.Dispatch<React.SetStateAction<string[]>>;
  setGroqLog: React.Dispatch<React.SetStateAction<Array<{ q: string; r: string; time: string }>>>;
}

export function useNovaConversation({
  config,
  setConfig,
  isAdmin,
  threads,
  setThreads,
  activeThreadIdRef,
  setActiveThreadId,
  activeDocIds,
  messages,
  setMessages,
  memoire,
  setMemoire,
  regles,
  setRegles,
  liens,
  synonymes,
  contexte,
  setContexte,
  sessions,
  modifiedIdentityTermsRef,
  lastIdentityUpdatedAtRef,
  addBotMessage,
  handleCreateSession,
  handleAddLink,
  handleDeleteLink,
  handleAddRule,
  handleAdjustWeight,
  setDernieresIdees,
  setGroqLog,
}: UseNovaConversationOptions) {
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingStatus, setThinkingStatus] = useState<string>('XHYBRIS Nova réfléchit...');
  const [isAgentActive, setIsAgentActive] = useState(false);

  const isNativeOffline = () =>
    Capacitor.isNativePlatform() && typeof navigator !== 'undefined' && navigator.onLine === false;

  const isNetworkFailure = (error: unknown) => {
    if (!Capacitor.isNativePlatform()) return false;
    if (isNativeOffline()) return true;
    const message = error instanceof Error ? error.message : String(error || '');
    return /failed to fetch|network request failed|load failed|network error|offline/i.test(message);
  };

  const capturePersonalNotesFromTrace = async (toolTrace?: ToolExecutionTrace[]) => {
    if (!Array.isArray(toolTrace) || toolTrace.length === 0) return;
    for (const trace of toolTrace) {
      if (trace.status !== 'success') continue;
      if (trace.resultSnippet === 'En attente de confirmation utilisateur') continue;
      if (trace.tool === 'create_note') {
        const title = typeof trace.args?.title === 'string' ? trace.args.title.trim() : '';
        const body = typeof trace.args?.body === 'string' ? trace.args.body.trim() : '';
        if (title && body) {
          const saved = await addNote({ title, body, source: 'note' }).catch(() => null);
          await upsertLongTermMemoryLocal({
            id: saved?.id ? `ltm_legacy_${saved.id}` : undefined,
            category: 'connaissance',
            subject: title,
            content: body,
            importance: 4,
            confidence: 0.95,
            source: 'outil',
            syncStatus: 'pending',
          }).catch(() => {});
        }
      } else if (trace.tool === 'memo_store') {
        const title = typeof trace.args?.sujet === 'string' ? trace.args.sujet.trim() : '';
        const body = typeof trace.args?.definition === 'string' ? trace.args.definition.trim() : '';
        if (title && body) {
          const saved = await addNote({ title, body, source: 'fait' }).catch(() => null);
          await upsertLongTermMemoryLocal({
            id: saved?.id ? `ltm_legacy_${saved.id}` : undefined,
            category: 'profil',
            subject: title,
            content: body,
            importance: 4,
            confidence: 0.95,
            source: 'outil',
            syncStatus: 'pending',
          }).catch(() => {});
        }
      }
    }
  };

  const handleAgentActionDecision = async (actionId: string, decision: 'approve' | 'reject') => {
    try {
      const result = await decideAgentAction(actionId, decision, isAdmin);
      if (decision === 'approve') {
        await capturePersonalNotesFromTrace(result.toolTrace);
      }
      let text = (result.text || '').trim();
      if (!text) {
        const toolNames =
          result.toolTrace && result.toolTrace.length > 0
            ? Array.from(new Set(result.toolTrace.map(t => t.tool))).join(', ')
            : 'action';
        text = `✅ Action validée et exécutée : ${toolNames}`;
      }
      addBotMessage(text, {
        source: 'systeme',
        toolTrace: result.toolTrace,
      });
    } catch (err: any) {
      addBotMessage(`Impossible de traiter cette action : ${err.message}`, { source: 'systeme' });
    }
  };

  const handleProcessUserMessage = async (
    rawMessage: string,
    options: { regenerate?: boolean } = {}
  ) => {
    const text = rawMessage.trim();
    if (!text) return;

    const isRegeneration = options.regenerate === true;
    const lastUserIndex = isRegeneration
      ? messages.map(message => message.author).lastIndexOf('Toi')
      : -1;
    const conversationMessages = lastUserIndex >= 0
      ? messages.slice(0, lastUserIndex + 1)
      : messages;

    const userMsg: ChatMessage = {
      id: `user_${Date.now()}`,
      author: 'Toi',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAtMs: Date.now(),
    };

    const currentThreadId = activeThreadIdRef.current;
    if (isRegeneration) {
      setMessages(conversationMessages);
      if (currentThreadId) {
        setThreads(prev =>
          prev.map(thread =>
            thread.id === currentThreadId
              ? {
                  ...thread,
                  updatedAt: new Date().toISOString(),
                  messages: thread.messages.slice(
                    0,
                    thread.messages.map(message => message.author).lastIndexOf('Toi') + 1
                  ),
                }
              : thread
          )
        );
      }
    } else if (!currentThreadId) {
      const newId = `thread_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      activeThreadIdRef.current = newId;
      setActiveThreadId(newId);

      const title = text.length > 38 ? text.slice(0, 38).trim() + '...' : text;
      const newThread: ChatThread = {
        id: newId,
        title,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [...messages, userMsg],
        docIds: activeDocIds.length > 0 ? [...activeDocIds] : undefined,
      };

      setThreads(prev => [newThread, ...prev]);
    } else {
      setThreads(prev =>
        prev.map(t =>
          t.id === currentThreadId
            ? { ...t, updatedAt: new Date().toISOString(), messages: [...t.messages, userMsg] }
            : t
        )
      );
    }

    if (!isRegeneration) {
      setMessages(prev => [...prev, userMsg]);
    }

    const setPublicThinkingStatus = (status: string) => {
      if (!isAdmin) setThinkingStatus(status);
    };

    try {
      // L’APK reste Cloud quand Internet est disponible, mais évite tout appel
      // réseau connu comme impossible et force alors la recherche locale.
      const requestConfig = isNativeOffline() && config.provider !== 'local_only'
        ? { ...config, provider: 'local_only' as const }
        : config;

      const pipelineResult = await runNovaPipeline({
        text,
        config: requestConfig,
        isAdmin,
        threadId: currentThreadId,
        activeDocIds,
        conversationMessages,
        memoire,
        regles,
        liens,
        synonymes,
        contexte,
        sessions,
        modifiedIdentityTerms: modifiedIdentityTermsRef.current,
        lastIdentityUpdatedAtMs: lastIdentityUpdatedAtRef.current,
        cognitionCallbacks: {
          onResetContext: () => setContexte([]),
          onPushContext: subject => setContexte(prev => [...prev, subject]),
          onCreateSession: sessionName => handleCreateSession(sessionName),
          onAddLink: (source, target) => handleAddLink(source, target),
          onDeleteLink: (source, target) => handleDeleteLink(source, target),
          onAddRule: (quant, sujet, prop, poids) => handleAddRule(quant, sujet, prop, poids),
          onAddMemoryFacts: (subject, defs) => {
            const nowIso = new Date().toISOString();
            setMemoire(prev => {
              const copy = { ...prev };
              const current = copy[subject] ? [...copy[subject]] : [];
              for (const d of defs) {
                current.unshift({
                  def: d,
                  poids: 0.85,
                  hits: 1,
                  source: 'manuel',
                  last_used: nowIso,
                  created: nowIso,
                });
              }
              copy[subject] = current;
              return copy;
            });
          },
          onDeleteMemorySubject: subject => {
            if (memoire[subject]) {
              setMemoire(prev => {
                const copy = { ...prev };
                delete copy[subject];
                return copy;
              });
            }
            if (regles[subject]) {
              setRegles(prev => {
                const copy = { ...prev };
                delete copy[subject];
                return copy;
              });
            }
          },
          onAdjustWeight: (subject, delta) => handleAdjustWeight(subject, delta),
        },
        uiCallbacks: {
          setIsThinking,
          setThinkingStatus,
          setPublicThinkingStatus,
          onTraceCaptured: trace => capturePersonalNotesFromTrace(trace),
        },
      });

      if (pipelineResult.nextProvider) {
        setConfig(prev => ({ ...prev, provider: pipelineResult.nextProvider! }));
      }
      if (pipelineResult.ideasLines) {
        setDernieresIdees(pipelineResult.ideasLines);
      }
      if (pipelineResult.memoireMutated) {
        setMemoire({ ...memoire });
      }
      if (pipelineResult.pushContextSubject) {
        const subject = pipelineResult.pushContextSubject;
        setContexte(prev => [...prev, subject]);
      }
      if (pipelineResult.activatedAgent) {
        setIsAgentActive(true);
      }

      setIsThinking(false);
      if (pipelineResult.reply !== undefined) {
        addBotMessage(
          pipelineResult.reply,
          pipelineResult.meta,
          pipelineResult.autoSpeakDirective
        );
      }

      if (pipelineResult.groqLogEntry) {
        const entry = pipelineResult.groqLogEntry;
        setGroqLog(prev => [{ q: entry.q, r: entry.r, time: new Date().toLocaleTimeString() }, ...prev.slice(0, 20)]);
      }

      if (pipelineResult.shouldProcessLayeredMemory && pipelineResult.reply !== undefined) {
        const activeThreadTitle =
          threads.find(t => t.id === currentThreadId)?.title ||
          (text.length > 42 ? `${text.slice(0, 42).trim()}...` : text);
        void processTurnLayeredMemory({
          threadId: currentThreadId || 'default',
          threadTitle: activeThreadTitle,
          userPrompt: text,
          assistantResponse: pipelineResult.reply,
          recentHistory: (pipelineResult.baseHistory || []).slice(-4),
          messageCount: conversationMessages.length + 2,
          skipRemoteExtract: pipelineResult.isSelfIdentityQuestion || config.provider === 'local_only',
        });
      }

      const shouldLearnNow =
        pipelineResult.shouldAutoLearn ?? Boolean(pipelineResult.learnCandidate);

      if (pipelineResult.learnCandidate && shouldLearnNow) {
        const learned = apprendreDeLLM(
          pipelineResult.learnCandidate.q,
          pipelineResult.learnCandidate.r,
          memoire,
          pipelineResult.learnCandidate.provider
        );
        if (learned) {
          const vec = await obtenirVecteur(learned.sujet);
          if (vec && vec.length > 0 && memoire[learned.sujet]?.[0]) {
            memoire[learned.sujet][0].vecteur = vec;
          }
          const updatedMemoire = { ...memoire };
          setMemoire(updatedMemoire);
          try {
            localStorage.setItem(`kaderbot_memoire_${config.activeSession}`, JSON.stringify(updatedMemoire));
          } catch {}
          setContexte(prev => [...prev, learned.sujet]);
        }
      }
    } catch (err: any) {
      if (isAdmin && err instanceof AdminSessionError) {
        return;
      }
      if (isNetworkFailure(err)) {
        try {
          setIsThinking(true);
          setPublicThinkingStatus('Connexion indisponible : recherche dans la Librairie locale...');
          const localFallback = await resolveLocalOnlyCognition({
            query: text,
            memoire,
            regles,
            liens,
            synonymes,
            contexte,
            systemPrompt: config.systemPrompt,
            onStatus: setPublicThinkingStatus,
          });
          addBotMessage(localFallback.text, { source: localFallback.source });
          return;
        } catch (fallbackError: any) {
          addBotMessage(`La connexion est indisponible et la Librairie locale n’a pas pu répondre : ${fallbackError.message}`, {
            source: 'systeme',
          });
          return;
        }
      }
      addBotMessage(`Erreur de connexion : ${err.message}`, { source: 'systeme' });
    } finally {
      setIsThinking(false);
    }
  };

  const handleRegenerateMessage = (text: string) => {
    void handleProcessUserMessage(text, { regenerate: true });
  };

  return {
    isThinking,
    thinkingStatus,
    isAgentActive,
    handleAgentActionDecision,
    handleProcessUserMessage,
    handleRegenerateMessage,
  };
}
