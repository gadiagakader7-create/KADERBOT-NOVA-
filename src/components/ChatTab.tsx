import React, { useState, useRef } from 'react';
import {
  Menu,
  MessageSquarePlus,
  ShieldCheck,
} from 'lucide-react';
import { ChatMessage, ChatThread, TtsVoiceName } from '../types/kaderbot';
import type { LocalResourceDownloadProgress } from '../services/localResourceDownloader';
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
  onAuthorizeLocalMoveIn?: () => void;
  onLaterLocalMoveIn?: () => void;
  onLearnMoreLocalMoveIn?: () => void;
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
  onAuthorizeLocalMoveIn,
  onLaterLocalMoveIn,
  onLearnMoreLocalMoveIn,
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

          {/* Badge Session cognitive flottant */}
          <div className="inline-flex items-center gap-2 min-w-0 px-3.5 py-2 rounded-2xl bg-[#121622]/85 border border-gray-800/80 text-[11px] sm:text-xs text-gray-300 font-mono shadow-lg shadow-black/40 backdrop-blur-md">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="truncate">Session cognitive : {activeSession === 'defaut' ? 'défaut' : activeSession}</span>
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
        onAuthorizeLocalMoveIn={onAuthorizeLocalMoveIn}
        onLaterLocalMoveIn={onLaterLocalMoveIn}
        onLearnMoreLocalMoveIn={onLearnMoreLocalMoveIn}
      />
    </div>
  );
};
