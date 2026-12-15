import React, { useState, useRef } from 'react';
import {
  Menu,
  MessageSquarePlus,
  ShieldCheck,
} from 'lucide-react';
import { ChatMessage, ChatThread, TtsVoiceName } from '../types/kaderbot';
import type { LocalResourceDownloadProgress } from '../services/localResourceDownloader';
import type { LocalMoveInSummary } from './LocalMoveIn';
import { DEFAULT_TTS_VOICE } from '../services/ttsService';
import { ChatAdminDrawer, ChatHistoryDrawer, type AdminMenuItem } from './chat/ChatDrawers';
import { ChatMessageList } from './chat/ChatMessageList';
import { ChatComposer } from './chat/ChatComposer';

export type { AdminMenuItem };

interface ChatTabProps {
  messages: ChatMessage[];
  isThinking: boolean;
  thinkingStatus?: string;
  onSendMessage: (text: string) => void;
  onClearMessages: () => void;
  onAdjustWeight: (sujet: string, delta: number) => void;
  soundEnabled: boolean;
  ttsVoice?: TtsVoiceName;
  preferLocalSpeech?: boolean;
  activeSession: string;
  prefilledText?: string;
  onClearPrefill?: () => void;
  onOpenActions?: () => void;
  isAdmin?: boolean;
  threads?: ChatThread[];
  activeThreadId?: string | null;
  onSelectThread?: (threadId: string) => void;
  onNewThread?: () => void;
  onDeleteThread?: (threadId: string) => void;
  onRenameThread?: (threadId: string, newTitle: string) => void;
  onMessageAnimationComplete?: (id: string) => void;
  onAgentActionDecision?: (actionId: string, decision: 'approve' | 'reject') => Promise<void>;
  onRegenerateMessage?: (text: string) => void;
  onOpenTools?: () => void;
  onOpenLibrary?: () => void;
  onOpenAttach?: () => void;
  onOpenAdminDrawer?: () => void;
  isAdminDrawerOpen?: boolean;
  onCloseAdminDrawer?: () => void;
  adminMenuItems?: AdminMenuItem[];
  showLocalMoveIn?: boolean;
  localMoveInProgress?: LocalResourceDownloadProgress | null;
  localMoveInPackSummary?: LocalMoveInSummary | null;
  onAuthorizeLocalMoveIn?: () => void;
  onLaterLocalMoveIn?: () => void;
  onLearnMoreLocalMoveIn?: () => void;
  onDismissLocalMoveIn?: () => void;
}

export const ChatTab: React.FC<ChatTabProps> = ({
  messages,
  isThinking,
  thinkingStatus,
  onSendMessage,
  onClearMessages,
  onAdjustWeight,
  ttsVoice = DEFAULT_TTS_VOICE,
  preferLocalSpeech = false,
  activeSession,
  prefilledText,
  onClearPrefill,
  isAdmin = false,
  threads = [],
  activeThreadId = null,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onAgentActionDecision,
  onRegenerateMessage,
  onOpenTools,
  onOpenLibrary,
  onOpenAttach,
  onOpenAdminDrawer,
  isAdminDrawerOpen = false,
  onCloseAdminDrawer,
  adminMenuItems = [],
  showLocalMoveIn = false,
  localMoveInProgress = null,
  localMoveInPackSummary = null,
  onAuthorizeLocalMoveIn,
  onLaterLocalMoveIn,
  onLearnMoreLocalMoveIn,
  onDismissLocalMoveIn,
}) => {
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const handleScrollUnits = (direction: 'up' | 'down') => {
    if (scrollContainerRef.current) {
      const amount = direction === 'up' ? -250 : 250;
      scrollContainerRef.current.scrollBy({ top: amount, behavior: 'smooth' });
    }
  };

  const hasActiveConversation = messages.length > 0 || Boolean(activeThreadId);

  const isMoveInBadgeActive =
    !isAdmin && Boolean(localMoveInProgress && localMoveInProgress.state !== 'error');

  const moveInPercent = (() => {
    if (!localMoveInProgress) return 0;
    switch (localMoveInProgress.state) {
      case 'manifest':
        return 8;
      case 'checking':
        return 14;
      case 'downloading': {
        const total = localMoveInProgress.totalBytes;
        if (total && total > 0) {
          return Math.min(84, 15 + Math.round((localMoveInProgress.downloadedBytes / total) * 69));
        }
        return 45;
      }
      case 'verifying':
        return 90;
      case 'importing':
        return 96;
      case 'installed':
        return 100;
      default:
        return 0;
    }
  })();

  const sessionBadgeLabel = (() => {
    if (!isMoveInBadgeActive || !localMoveInProgress) {
      return `Session cognitive : ${activeSession === 'defaut' ? 'défaut' : activeSession}`;
    }
    switch (localMoveInProgress.state) {
      case 'manifest':
      case 'checking':
        return 'Emménagement…';
      case 'downloading':
        return `Emménagement · ${moveInPercent}%`;
      case 'verifying':
        return 'Vérification SHA-256…';
      case 'importing':
        return 'Import Librairie…';
      case 'installed':
        return 'Librairie locale prête ✓';
      default:
        return `Session cognitive : ${activeSession === 'defaut' ? 'défaut' : activeSession}`;
    }
  })();

  return (
    <div className={`flex-1 flex flex-col h-full min-h-0 relative overflow-hidden bg-[#050508] ${isAdmin ? 'cyber-bg' : 'public-bg'}`}>
      {/* Header : Badges et boutons 100% flottants avec ombrage doux sans bandeau plaqué */}
      <div className="shrink-0 flex-shrink-0 px-3.5 sm:px-6 pt-3.5 pb-1 bg-transparent flex items-center justify-between gap-2.5 z-20 pointer-events-none">
        <div className="flex items-center gap-2.5 min-w-0 pointer-events-auto">
          {/* Bouton Hamburger flottant */}
          <button
            onClick={() => setIsHistoryOpen(true)}
            className="p-2.5 rounded-2xl bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-gray-300 hover:text-emerald-300 shadow-lg shadow-black/40 backdrop-blur-md transition-all active:scale-95 shrink-0"
            title="Ouvrir l'historique des discussions"
          >
            <Menu className="w-4 h-4" />
          </button>

          {/* Badge Session cognitive flottant (sert aussi de barre de progression verte à l'emménagement) */}
          <div
            className={`relative overflow-hidden inline-flex items-center gap-2 min-w-0 px-3.5 py-2 rounded-2xl bg-[#121622]/85 border text-[11px] sm:text-xs font-mono shadow-lg shadow-black/40 backdrop-blur-md transition-colors duration-300 ${
              isMoveInBadgeActive
                ? 'border-emerald-500/60 text-emerald-100'
                : 'border-gray-800/80 text-gray-300'
            }`}
            title={localMoveInProgress?.message || undefined}
          >
            {isMoveInBadgeActive && (
              <span
                className="absolute inset-y-0 left-0 bg-gradient-to-r from-emerald-600/50 to-emerald-400/40 transition-all duration-300 ease-out"
                style={{ width: `${moveInPercent}%` }}
                aria-hidden="true"
              />
            )}
            <span className="relative z-10 w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="relative z-10 truncate">{sessionBadgeLabel}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
          {isAdmin && onOpenAdminDrawer && (
            <button
              type="button"
              onClick={onOpenAdminDrawer}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-gray-200 hover:text-emerald-300 text-xs font-semibold shadow-lg shadow-black/40 backdrop-blur-md transition-all active:scale-95 shrink-0"
              title="Ouvrir l'espace admin"
              aria-label="Ouvrir l'espace admin"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Admin</span>
            </button>
          )}

          {/* Bouton + (Nouveau Chat) flottant : caché lorsqu'il n'y a pas encore de conversation active */}
          {hasActiveConversation && (
            <button
              onClick={onNewThread || onClearMessages}
              className="p-2.5 rounded-2xl bg-[#121622]/85 hover:bg-[#181e2e] border border-gray-800/80 hover:border-emerald-500/40 text-gray-300 hover:text-emerald-300 shadow-lg shadow-black/40 backdrop-blur-md transition-all active:scale-95 shrink-0"
              title="Démarrer une nouvelle discussion"
              aria-label="Nouvelle discussion"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <ChatHistoryDrawer
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        threads={threads}
        activeThreadId={activeThreadId}
        onSelectThread={onSelectThread}
        onNewThread={onNewThread}
        onDeleteThread={onDeleteThread}
        onRenameThread={onRenameThread}
        onOpenLibrary={onOpenLibrary}
        onOpenTools={onOpenTools}
      />

      <ChatAdminDrawer
        isAdmin={isAdmin}
        isOpen={isAdminDrawerOpen}
        onClose={onCloseAdminDrawer}
        adminMenuItems={adminMenuItems}
      />

      <ChatMessageList
        messages={messages}
        isThinking={isThinking}
        thinkingStatus={thinkingStatus}
        isAdmin={isAdmin}
        ttsVoice={ttsVoice}
        preferLocalSpeech={preferLocalSpeech}
        onAdjustWeight={onAdjustWeight}
        onAgentActionDecision={onAgentActionDecision}
        onSendMessage={onSendMessage}
        onRegenerateMessage={onRegenerateMessage}
        scrollContainerRef={scrollContainerRef}
      />

      <ChatComposer
        isAdmin={isAdmin}
        isThinking={isThinking}
        prefilledText={prefilledText}
        onClearPrefill={onClearPrefill}
        onSendMessage={onSendMessage}
        onOpenAttach={onOpenAttach}
        onScrollUnits={handleScrollUnits}
        showLocalMoveIn={showLocalMoveIn}
        localMoveInProgress={localMoveInProgress}
        localMoveInPackSummary={localMoveInPackSummary}
        onAuthorizeLocalMoveIn={onAuthorizeLocalMoveIn}
        onLaterLocalMoveIn={onLaterLocalMoveIn}
        onLearnMoreLocalMoveIn={onLearnMoreLocalMoveIn}
        onDismissLocalMoveIn={onDismissLocalMoveIn}
      />
    </div>
  );
};
