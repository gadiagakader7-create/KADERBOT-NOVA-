import React, { useState, useRef, useEffect } from 'react';
import {
  Loader2,
  Volume2,
  Brain,
  ThumbsUp,
  ThumbsDown,
  Copy,
  Check,
  X,
  RefreshCw,
  Square,
} from 'lucide-react';
import { ChatMessage, TtsVoiceName } from '../../types/kaderbot';
import {
  DEFAULT_TTS_VOICE,
  getTtsPlaybackState,
  playTtsSpeech,
  stopTtsSpeech,
  subscribeTtsPlayback,
  type TtsPlaybackState,
} from '../../services/ttsService';
import {
  FeedbackRating,
  loadLocalFeedbackVotes,
  saveLocalFeedbackVote,
  submitUserFeedback,
} from '../../services/feedbackService';
import { MarkdownMessage } from './MarkdownMessage';
import {
  AgentActionApproval,
  AgentTraceAccordion,
  PublicReflectionTimeline,
  ReflectionLine,
  ThinkingAccordion,
} from './AgentTracePanels';

interface ChatMessageListProps {
  messages: ChatMessage[];
  isThinking: boolean;
  thinkingStatus?: string;
  isAdmin: boolean;
  ttsVoice?: TtsVoiceName;
  preferLocalSpeech?: boolean;
  onAdjustWeight: (sujet: string, delta: number) => void;
  onAgentActionDecision?: (actionId: string, decision: 'approve' | 'reject') => Promise<void>;
  onSendMessage: (text: string) => void;
  onRegenerateMessage?: (text: string) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

const getAdminSourceLabel = (source?: string) => {
  switch (source) {
    case 'groq-agent':
      return '🤖 Agent Groq';
    case 'openrouter-agent':
      return '🤖 Agent OpenRouter';
    case 'groq-chat':
      return '⚡ Groq Chat';
    case 'deduction':
      return '⛓️ Déduction logique';
    case 'local_memoire':
      return '🧠 Mémoire interne';
    case 'regle':
      return '📐 Règle universelle';
    case 'gemini':
      return '✨ Gemini 3.8';
    case 'groq':
      return '⚡ Groq';
    case 'openrouter':
      return '🦙 Llama (OpenRouter)';
    default:
      return 'Système';
  }
};

export const ChatMessageList: React.FC<ChatMessageListProps> = ({
  messages,
  isThinking,
  thinkingStatus,
  isAdmin,
  ttsVoice = DEFAULT_TTS_VOICE,
  preferLocalSpeech = false,
  onAdjustWeight,
  onAgentActionDecision,
  onSendMessage,
  onRegenerateMessage,
  scrollContainerRef,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedbackVotes, setFeedbackVotes] = useState<Record<string, FeedbackRating>>(() =>
    loadLocalFeedbackVotes()
  );
  const [feedbackBannerId, setFeedbackBannerId] = useState<string | null>(null);
  const [pendingDownvoteId, setPendingDownvoteId] = useState<string | null>(null);
  const [downvoteComment, setDownvoteComment] = useState('');
  const [submittingFeedbackId, setSubmittingFeedbackId] = useState<string | null>(null);
  const [ttsState, setTtsState] = useState<TtsPlaybackState>(() => getTtsPlaybackState());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({
        top: scrollContainerRef.current.scrollHeight,
        behavior: 'auto',
      });
    } else {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [messages, isThinking, scrollContainerRef]);

  useEffect(() => {
    return subscribeTtsPlayback(setTtsState);
  }, []);

  const findPrecedingUserPrompt = (assistantIndex: number): string => {
    for (let i = assistantIndex - 1; i >= 0; i -= 1) {
      if (messages[i]?.author === 'Toi' && messages[i]?.text) {
        return messages[i].text;
      }
    }
    return '';
  };

  const handleSendFeedback = async (
    msg: ChatMessage,
    msgIdx: number,
    rating: FeedbackRating,
    comment?: string
  ) => {
    if (feedbackVotes[msg.id] || submittingFeedbackId === msg.id) return;

    setSubmittingFeedbackId(msg.id);
    if (isAdmin && msg.meta?.sujet) {
      onAdjustWeight(msg.meta.sujet, rating === 'up' ? 0.1 : -0.15);
    }

    const userPrompt = findPrecedingUserPrompt(msgIdx);
    const modelLabel = msg.meta?.model || msg.meta?.source || '';

    setFeedbackVotes(prev => ({ ...prev, [msg.id]: rating }));
    saveLocalFeedbackVote(msg.id, rating);
    setPendingDownvoteId(null);
    setDownvoteComment('');
    setFeedbackBannerId(msg.id);
    setTimeout(() => {
      setFeedbackBannerId(prev => (prev === msg.id ? null : prev));
    }, 2600);

    try {
      await submitUserFeedback({
        rating,
        comment,
        userPrompt,
        assistantResponse: msg.text || '',
        messageId: msg.id,
        model: modelLabel,
      });
    } catch {
      // Sauvegarde locale déjà effectuée pour l'UI
    } finally {
      setSubmittingFeedbackId(prev => (prev === msg.id ? null : prev));
    }
  };

  const handleToggleSpeak = (msgId: string, text: string) => {
    if (ttsState.messageId === msgId && ttsState.status !== 'idle') {
      stopTtsSpeech();
      return;
    }
    void playTtsSpeech({
      messageId: msgId,
      text,
      voice: ttsVoice,
      allowFallback: true,
      preferLocalOnly: preferLocalSpeech,
    });
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleRegenerate = () => {
    if (isThinking) return;
    const lastUserMessage = [...messages].reverse().find(message => message.author === 'Toi');
    if (lastUserMessage?.text?.trim()) {
      if (onRegenerateMessage) {
        onRegenerateMessage(lastUserMessage.text.trim());
      } else {
        onSendMessage(lastUserMessage.text.trim());
      }
    }
  };

  const hasMessages = messages.length > 0;
  const latestBotMessageId = [...messages].reverse().find(message => message.author !== 'Toi')?.id;

  return (
    <div
      ref={scrollContainerRef}
      style={{ overflowAnchor: 'none' }}
      className="flex-1 overflow-y-auto min-h-0 px-4 py-4 sm:px-6 sm:py-6 overscroll-contain [overflow-anchor:none]"
    >
      <div className="max-w-4xl mx-auto w-full min-h-full flex flex-col">
        {!hasMessages ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-4 pb-10 sm:pb-16">
            <div className="relative mb-6">
              <div className="absolute inset-0 rounded-full bg-emerald-500/20 blur-2xl animate-pulse-glow" />
              <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-full border-2 border-emerald-400/70 bg-[#0E131F] flex items-center justify-center shadow-[0_0_35px_rgba(16,163,127,0.28)]">
                <Brain className="w-10 h-10 sm:w-12 sm:h-12 text-emerald-400 animate-pulse" strokeWidth={1.5} />
              </div>
            </div>
            <h1 className="max-w-xl text-xl sm:text-2xl md:text-3xl font-semibold tracking-tight text-gray-100 leading-tight">
              {isAdmin
                ? 'Bonjour, bienvenue administrateur'
                : 'Bonjour, que souhaites-tu faire aujourd’hui avec XHYBRIS Nova ?'}
            </h1>
            <p className="mt-3 text-xs sm:text-sm text-gray-500">Ton assistant personnel, prêt à t’aider.</p>
          </div>
        ) : (
          <div className="space-y-4 sm:space-y-6">
            {messages.map((msg, idx) => {
              const isUser = msg.author === 'Toi';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} group transition-all`}
                >
                  {!isAdmin && !isUser && <PublicReflectionTimeline toolTrace={msg.meta?.toolTrace} />}

                  {/* Author name & source badge */}
                  <div
                    className={`flex items-center gap-2 mb-1 px-1 text-[11px] font-semibold ${
                      isUser ? 'text-gray-400' : 'text-emerald-400'
                    }`}
                  >
                    <span>{isUser ? 'TOI' : 'XHYBRIS Nova'}</span>
                    {isAdmin && !isUser && msg.meta?.source && (
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-gray-800 text-gray-400 border border-gray-700/60">
                        {getAdminSourceLabel(msg.meta.source)}
                      </span>
                    )}
                    {isAdmin && !isUser && msg.meta?.isFallback && (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-950/70 text-amber-300 border border-amber-500/40 cursor-help"
                        title={msg.meta.fallbackReason || 'Mode dégradé sans recherche'}
                      >
                        ⚠️ Mode dégradé (sans recherche)
                      </span>
                    )}
                    <span className="text-gray-600 text-[10px]">{msg.timestamp}</span>
                  </div>

                  {/* Message presentation: User Bubble vs Bot Free Flow (DeepSeek style) */}
                  {isUser ? (
                    <div className={`relative max-w-[85%] rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 ${isAdmin ? 'text-xs sm:text-sm' : 'text-sm sm:text-base'} leading-relaxed shadow-lg bg-[#1E2028] text-white border border-gray-700/60 rounded-tr-sm`}>
                      <div className="whitespace-pre-wrap break-words">{msg.text || ''}</div>
                      <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1">
                        <button
                          onClick={() => handleCopy(msg.id, msg.text || '')}
                          className="p-1 rounded bg-gray-800/80 hover:bg-gray-700 text-gray-400 hover:text-white text-[10px]"
                          title="Copier le texte"
                        >
                          {copiedId === msg.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className={`relative w-full max-w-none bg-transparent px-0 py-2 ${isAdmin ? 'text-xs sm:text-sm' : 'text-base sm:text-[17px]'} leading-7 text-gray-100 animate-in fade-in duration-500 animate-fade-in public-markdown`}>
                      <MarkdownMessage text={msg.text || ''} />

                      {isAdmin && msg.meta?.toolTrace && msg.meta.toolTrace.length > 0 && (
                        <AgentTraceAccordion toolTrace={msg.meta.toolTrace} />
                      )}

                      {msg.meta?.pendingAction && onAgentActionDecision && (
                        <AgentActionApproval
                          action={msg.meta.pendingAction}
                          onDecision={onAgentActionDecision}
                        />
                      )}

                      {isAdmin && msg.meta?.chemin && msg.meta.chemin.length > 1 && (
                        <div className="mt-2.5 pt-2 border-t border-gray-800/80 flex items-center gap-1.5 flex-wrap text-[11px] text-cyan-300 font-mono">
                          <span className="text-gray-500">Chaîne cognitive :</span>
                          {msg.meta.chemin.map((step, stepIdx) => (
                            <React.Fragment key={stepIdx}>
                              <span className="bg-cyan-950/50 px-1.5 py-0.5 rounded border border-cyan-800/30">
                                {step}
                              </span>
                              {stepIdx < msg.meta!.chemin!.length - 1 && <span className="text-gray-600">→</span>}
                            </React.Fragment>
                          ))}
                        </div>
                      )}

                      {isAdmin && msg.meta?.sujet && (
                        <div className="mt-3 pt-2.5 border-t border-gray-800/80 flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-[11px] text-gray-400">
                            Ce fait sur <span className="text-emerald-400 font-mono font-bold">{msg.meta.sujet}</span> est-il exact ?
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => onAdjustWeight(msg.meta!.sujet!, 0.1)}
                              className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium transition active:scale-95"
                              title="Renforcer le poids de confiance (+0.1)"
                            >
                              <ThumbsUp className="w-3 h-3" />
                              <span>Exact (+0.1)</span>
                            </button>
                            <button
                              onClick={() => onAdjustWeight(msg.meta!.sujet!, -0.15)}
                              className="flex items-center gap-1 px-2 py-0.5 rounded bg-rose-950/70 hover:bg-rose-900 border border-rose-500/30 text-rose-300 text-[11px] font-medium transition active:scale-95"
                              title="Baisser le poids de confiance (-0.15)"
                            >
                              <ThumbsDown className="w-3 h-3" />
                              <span>Inexact (-0.15)</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Barre d’outils discrète (public) */}
                      <div
                        className={`mt-2 flex items-center gap-1 text-gray-500 transition-opacity ${
                          feedbackVotes[msg.id] || pendingDownvoteId === msg.id
                            ? 'opacity-100'
                            : 'opacity-65 hover:opacity-100'
                        } ${isAdmin ? 'hidden' : ''}`}
                      >
                        <button
                          onClick={() => handleCopy(msg.id, msg.text || '')}
                          className="p-1.5 rounded-lg hover:bg-gray-800 text-gray-400 hover:text-white transition"
                          title="Copier le texte"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleSpeak(msg.id, msg.text || '')}
                          className={`p-1.5 rounded-lg transition ${
                            ttsState.messageId === msg.id && ttsState.status === 'playing'
                              ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/40'
                              : ttsState.messageId === msg.id && ttsState.status === 'loading'
                              ? 'bg-cyan-950/70 text-cyan-300 border border-cyan-500/30'
                              : 'hover:bg-gray-800 text-gray-400 hover:text-white'
                          }`}
                          title={
                            ttsState.messageId === msg.id && ttsState.status === 'playing'
                              ? 'Arrêter la lecture'
                              : ttsState.messageId === msg.id && ttsState.status === 'loading'
                              ? 'Génération vocale...'
                              : 'Lire à haute voix'
                          }
                        >
                          {ttsState.messageId === msg.id && ttsState.status === 'loading' ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : ttsState.messageId === msg.id && ttsState.status === 'playing' ? (
                            <Square className="w-3.5 h-3.5 fill-current" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                          onClick={() => void handleSendFeedback(msg, idx, 'up')}
                          className={`p-1.5 rounded-lg transition ${
                            feedbackVotes[msg.id] === 'up'
                              ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-500/40'
                              : 'hover:bg-emerald-950/60 text-gray-400 hover:text-emerald-300 disabled:opacity-35'
                          }`}
                          title="Réponse utile"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                          onClick={() => {
                            if (pendingDownvoteId === msg.id) {
                              setPendingDownvoteId(null);
                              setDownvoteComment('');
                            } else {
                              setPendingDownvoteId(msg.id);
                              setDownvoteComment('');
                            }
                          }}
                          className={`p-1.5 rounded-lg transition ${
                            feedbackVotes[msg.id] === 'down' || pendingDownvoteId === msg.id
                              ? 'bg-rose-950/80 text-rose-400 border border-rose-500/40'
                              : 'hover:bg-rose-950/60 text-gray-400 hover:text-rose-300 disabled:opacity-35'
                          }`}
                          title="Réponse à améliorer"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                        {msg.id === latestBotMessageId && (
                          <button
                            onClick={handleRegenerate}
                            disabled={isThinking}
                            className="p-1.5 rounded-lg hover:bg-gray-800 disabled:opacity-40 text-gray-400 hover:text-white transition"
                            title="Régénérer cette réponse"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {feedbackBannerId === msg.id && (
                          <span className="ml-1.5 text-[11px] text-emerald-400 font-medium animate-in fade-in duration-150">
                            Merci pour ton retour !
                          </span>
                        )}
                      </div>

                      {/* Barre d'outils (admin) */}
                      {isAdmin && (
                        <div className="mt-2 flex items-center gap-2 text-gray-500 opacity-75 hover:opacity-100 transition-opacity flex-wrap">
                          <button
                            onClick={() => handleCopy(msg.id, msg.text || '')}
                            className="px-2 py-1 rounded bg-gray-900/80 hover:bg-gray-800 border border-gray-800 text-gray-400 hover:text-white text-[11px] flex items-center gap-1.5 transition"
                            title="Copier le texte"
                          >
                            {copiedId === msg.id ? <><Check className="w-3 h-3 text-emerald-400" /><span className="text-emerald-400">Copié</span></> : <><Copy className="w-3 h-3" /><span>Copier</span></>}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleSpeak(msg.id, msg.text || '')}
                            className={`px-2 py-1 rounded border text-[11px] flex items-center gap-1.5 transition ${
                              ttsState.messageId === msg.id && ttsState.status === 'playing'
                                ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
                                : ttsState.messageId === msg.id && ttsState.status === 'loading'
                                ? 'bg-cyan-950/70 border-cyan-500/40 text-cyan-300'
                                : 'bg-gray-900/80 hover:bg-gray-800 border-gray-800 text-gray-400 hover:text-white'
                            }`}
                            title={
                              ttsState.messageId === msg.id && ttsState.status === 'playing'
                                ? 'Arrêter la lecture'
                                : ttsState.messageId === msg.id && ttsState.status === 'loading'
                                ? 'Génération vocale...'
                                : 'Lire à haute voix'
                            }
                          >
                            {ttsState.messageId === msg.id && ttsState.status === 'loading' ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Audio...</span>
                              </>
                            ) : ttsState.messageId === msg.id && ttsState.status === 'playing' ? (
                              <>
                                <Square className="w-3 h-3 fill-current" />
                                <span>Arrêter</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3 h-3" />
                                <span>Écouter</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                            onClick={() => void handleSendFeedback(msg, idx, 'up')}
                            className={`p-1.5 rounded border transition ${
                              feedbackVotes[msg.id] === 'up'
                                ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-400'
                                : 'bg-gray-900/80 hover:bg-emerald-950/60 border-gray-800 text-gray-400 hover:text-emerald-300 disabled:opacity-35'
                            }`}
                            title="Enregistrer un feedback positif"
                          >
                            <ThumbsUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(feedbackVotes[msg.id]) || submittingFeedbackId === msg.id}
                            onClick={() => {
                              if (pendingDownvoteId === msg.id) {
                                setPendingDownvoteId(null);
                                setDownvoteComment('');
                              } else {
                                setPendingDownvoteId(msg.id);
                                setDownvoteComment('');
                              }
                            }}
                            className={`p-1.5 rounded border transition ${
                              feedbackVotes[msg.id] === 'down' || pendingDownvoteId === msg.id
                                ? 'bg-rose-950/80 border-rose-500/40 text-rose-400'
                                : 'bg-gray-900/80 hover:bg-rose-950/60 border-gray-800 text-gray-400 hover:text-rose-300 disabled:opacity-35'
                            }`}
                            title="Enregistrer un feedback négatif"
                          >
                            <ThumbsDown className="w-3 h-3" />
                          </button>
                          {feedbackBannerId === msg.id && (
                            <span className="text-[11px] text-emerald-400 font-medium">
                              Retour enregistré !
                            </span>
                          )}
                        </div>
                      )}

                      {/* Panneau compact optionnel quand l'utilisateur clique sur 👎 */}
                      {pendingDownvoteId === msg.id && !feedbackVotes[msg.id] && (
                        <div className="mt-2 p-2.5 rounded-xl bg-[#090B10] border border-rose-500/30 space-y-2 max-w-md animate-in fade-in duration-150">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-rose-300 font-medium">
                              Qu&apos;est-ce qui pourrait être amélioré ?
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPendingDownvoteId(null);
                                setDownvoteComment('');
                              }}
                              className="text-gray-500 hover:text-gray-300"
                              title="Fermer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {['Inexact', 'Hors sujet', 'Trop long', 'Incomplet'].map(tag => (
                              <button
                                key={tag}
                                type="button"
                                onClick={() =>
                                  setDownvoteComment(prev =>
                                    prev ? `${prev}, ${tag}` : tag
                                  )
                                }
                                className="px-2 py-0.5 rounded-md bg-gray-900 hover:bg-gray-800 border border-gray-800 text-[10px] text-gray-300 transition"
                              >
                                {tag}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={downvoteComment}
                              onChange={e => setDownvoteComment(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSendFeedback(msg, idx, 'down', downvoteComment);
                                }
                              }}
                              placeholder="Préciser (optionnel)..."
                              maxLength={500}
                              className="flex-1 bg-[#050508] border border-gray-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-rose-500/50"
                            />
                            <button
                              type="button"
                              disabled={submittingFeedbackId === msg.id}
                              onClick={() => void handleSendFeedback(msg, idx, 'down', downvoteComment)}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-medium transition shrink-0"
                            >
                              Envoyer
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {isThinking && (
              isAdmin
                ? <ThinkingAccordion thinkingStatus={thinkingStatus} />
                : <ReflectionLine status={thinkingStatus} />
            )}
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>
    </div>
  );
};
