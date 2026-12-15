import React, { useState, useEffect, useRef } from 'react';
import { Capacitor } from '@capacitor/core';

import { AppConfig } from './types/kaderbot';
import { syncLayeredMemoryWithSupabase } from './domains/cognition';
import { ChatTab } from './components/ChatTab';
import { KnowledgeGraphTab } from './components/KnowledgeGraphTab';
import { RulesTab } from './components/RulesTab';
import { ToolsTab } from './components/ToolsTab';
import { SessionsTab } from './components/SessionsTab';
import { CodeWorkspaceTab } from './components/CodeWorkspaceTab';
import { LibraryTab } from './components/LibraryTab';
import { IdentityTab } from './components/IdentityTab';
import { FeedbacksTab } from './components/FeedbacksTab';
import { MemoryTab } from './components/MemoryTab';
import { AttachSheet } from './components/AttachSheet';
import { ActionMenuModal } from './components/ActionMenuModal';
import { SettingsModal } from './components/SettingsModal';
import { AdminAuthScreen } from './components/AdminAuthScreen';
import { LocalMoveInPage } from './components/LocalMoveIn';
import { buildAdminMenuItems, type AppTabId } from './components/adminMenuItems';
import { NOVA_DEFAULT_SYSTEM_PROMPT } from './domains/identity';
import { initOtaOnStartup } from './services/otaService';
import { DEFAULT_TTS_VOICE, stopTtsSpeech } from './domains/action';
import { useAdminAuth } from './hooks/useAdminAuth';
import { useLocalMoveIn } from './hooks/useLocalMoveIn';
import { useChatThreads } from './hooks/useChatThreads';
import { useCognitiveMemoryState } from './hooks/useCognitiveMemoryState';
import { useNovaConversation } from './hooks/useNovaConversation';

function loadInitialAppConfig(): AppConfig {
  const saved = localStorage.getItem('kaderbot_config');
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (parsed.groqModel === 'llama-3.3-70b-versatile' || !parsed.groqModel) {
        parsed.groqModel = 'openai/gpt-oss-120b';
      }
      if (!parsed.openrouterModel) {
        parsed.openrouterModel = 'meta-llama/llama-3.3-70b-instruct:free';
      }
      if (
        !parsed.systemPrompt ||
        !parsed.systemPrompt.includes('120 mots') ||
        /kaderbot/i.test(parsed.systemPrompt) ||
        !parsed.systemPrompt.includes('RÈGLE DE PRONOM')
      ) {
        parsed.systemPrompt = NOVA_DEFAULT_SYSTEM_PROMPT;
      }
      if (!parsed.ttsVoice) {
        parsed.ttsVoice = DEFAULT_TTS_VOICE;
      }
      return parsed;
    } catch {}
  }
  return {
    provider: 'gemini',
    geminiApiKey: '',
    groqApiKey: '',
    openrouterApiKey: '',
    groqModel: 'openai/gpt-oss-120b',
    openrouterModel: 'meta-llama/llama-3.3-70b-instruct:free',
    geminiModel: 'gemini-3.8-flash',
    adminToken: '',
    systemPrompt: NOVA_DEFAULT_SYSTEM_PROMPT,
    activeSession: 'defaut',
    soundEnabled: false,
    ttsVoice: DEFAULT_TTS_VOICE,
    autoLearnFromLLM: true,
  };
}

export default function App() {
  const isMobileNative = typeof window !== 'undefined' && Capacitor.isNativePlatform();
  const [activeTab, setActiveTab] = useState<AppTabId>('chat');
  const [config, setConfig] = useState<AppConfig>(loadInitialAppConfig);
  const [chatPrefill, setChatPrefill] = useState('');

  // État des modales et du tiroir Espace admin
  const [isActionsModalOpen, setIsActionsModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isAdminDrawerOpen, setIsAdminDrawerOpen] = useState(false);
  const [isAttachSheetOpen, setIsAttachSheetOpen] = useState(false);

  const lockCleanupRef = useRef<() => void>(() => {});
  const {
    isAdmin,
    hasAdminUrlParam,
    lockAdmin,
    exitToPublic,
    handleAdminAuthenticated,
  } = useAdminAuth({
    isMobileNative,
    setConfig,
    onLockCleanup: () => lockCleanupRef.current(),
  });

  const {
    isLocalMoveInPromptOpen,
    setIsLocalMoveInPromptOpen,
    isLocalMoveInInfoOpen,
    setIsLocalMoveInInfoOpen,
    localMoveInProgress,
    localMoveInPackSummary,
    postponeLocalMoveIn,
    dismissLocalMoveIn,
    authorizeLocalMoveIn,
  } = useLocalMoveIn(isAdmin, activeTab);

  const {
    threads,
    setThreads,
    activeThreadId,
    setActiveThreadId,
    activeThreadIdRef,
    messages,
    setMessages,
    activeDocIds,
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
  } = useChatThreads(config);

  const {
    sessions,
    memoire,
    setMemoire,
    regles,
    setRegles,
    liens,
    setLiens,
    synonymes,
    contexte,
    setContexte,
    setDernieresIdees,
    setGroqLog,
    isIdentityOutOfSync,
    setIsIdentityOutOfSync,
    lastIdentityUpdatedAtRef,
    modifiedIdentityTermsRef,
    handleIdentitySnapshotChange,
    handleIdentityUpdated,
    handlePushMemoryToServer,
    handlePullMemoryFromServer,
    handleAdjustHits,
    handleSelectSession,
    handleCreateSession,
    handleAdjustWeight,
    handleAddRule,
    handleDeleteRule,
    handleAddLink,
    handleDeleteLink,
  } = useCognitiveMemoryState({
    isAdmin,
    config,
    setConfig,
    addBotMessage,
  });

  lockCleanupRef.current = () => {
    setIsAdminDrawerOpen(false);
    setIsSettingsModalOpen(false);
    setIsActionsModalOpen(false);
    setIsAttachSheetOpen(false);
    setActiveTab('chat');
    setIsIdentityOutOfSync(false);
    resetActiveThreadState();
  };

  const {
    isThinking,
    thinkingStatus,
    isAgentActive,
    handleAgentActionDecision,
    handleProcessUserMessage,
    handleRegenerateMessage,
  } = useNovaConversation({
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
  });

  // Vérification OTA silencieuse et non bloquante au démarrage (application mobile uniquement)
  useEffect(() => {
    void initOtaOnStartup('production');
  }, []);

  // Synchronisation initiale et au retour en ligne de la mémoire à 3 couches (Local IndexedDB ↔ Supabase)
  useEffect(() => {
    void syncLayeredMemoryWithSupabase();
    const handleOnlineSync = () => {
      void syncLayeredMemoryWithSupabase();
    };
    window.addEventListener('online', handleOnlineSync);
    return () => window.removeEventListener('online', handleOnlineSync);
  }, []);

  // Persistance automatique de la configuration dans localStorage
  useEffect(() => {
    localStorage.setItem('kaderbot_config', JSON.stringify(config));
  }, [config]);

  // En mode public, restreindre les onglets aux vues autorisées ('chat', 'tools', 'library')
  useEffect(() => {
    if (
      !isAdmin &&
      (activeTab === 'graph' ||
        activeTab === 'rules' ||
        activeTab === 'sessions' ||
        activeTab === 'workspace' ||
        activeTab === 'identity' ||
        activeTab === 'feedbacks' ||
        activeTab === 'memory')
    ) {
      setActiveTab('chat');
    }
  }, [isAdmin, activeTab]);

  const adminMenuItems = buildAdminMenuItems({
    isAdmin,
    isIdentityOutOfSync,
    closeDrawer: () => setIsAdminDrawerOpen(false),
    setActiveTab,
    openSettingsModal: () => setIsSettingsModalOpen(true),
    openActionsModal: () => setIsActionsModalOpen(true),
    lockAdmin,
  });

  return (
    <div className="fixed inset-0 h-full w-full max-h-[100dvh] flex flex-col bg-[#050508] text-gray-100 font-sans selection:bg-emerald-500/20 selection:text-emerald-300 overflow-hidden safe-area-app">
      {/* Espace de travail principal */}
      <main className="flex-1 flex flex-col min-h-0 w-full overflow-hidden relative">
        {activeTab === 'chat' && (
          <ChatTab
            messages={messages}
            isThinking={isThinking}
            thinkingStatus={thinkingStatus}
            onSendMessage={handleProcessUserMessage}
            onClearMessages={handleNewThread}
            onAdjustWeight={handleAdjustWeight}
            soundEnabled={config.soundEnabled}
            ttsVoice={config.ttsVoice || DEFAULT_TTS_VOICE}
            preferLocalSpeech={config.provider === 'local_only'}
            activeSession={config.activeSession}
            prefilledText={chatPrefill}
            onClearPrefill={() => setChatPrefill('')}
            onOpenActions={() => {
              if (isAdmin) setIsActionsModalOpen(true);
            }}
            isAdmin={isAdmin}
            threads={threads}
            activeThreadId={activeThreadId}
            onSelectThread={handleSelectThread}
            onNewThread={handleNewThread}
            onDeleteThread={handleDeleteThread}
            onRenameThread={handleRenameThread}
            onMessageAnimationComplete={handleMessageAnimationComplete}
            onAgentActionDecision={handleAgentActionDecision}
            onRegenerateMessage={isAdmin ? undefined : handleRegenerateMessage}
            onOpenTools={() => setActiveTab('tools')}
            onOpenLibrary={() => setActiveTab('library')}
            onOpenAttach={() => setIsAttachSheetOpen(true)}
            onOpenAdminDrawer={isAdmin ? () => setIsAdminDrawerOpen(true) : undefined}
            isAdminDrawerOpen={isAdmin ? isAdminDrawerOpen : false}
            onCloseAdminDrawer={() => setIsAdminDrawerOpen(false)}
            adminMenuItems={adminMenuItems}
            showLocalMoveIn={!isAdmin && isLocalMoveInPromptOpen}
            localMoveInProgress={localMoveInProgress}
            localMoveInPackSummary={localMoveInPackSummary}
            onAuthorizeLocalMoveIn={authorizeLocalMoveIn}
            onLaterLocalMoveIn={postponeLocalMoveIn}
            onLearnMoreLocalMoveIn={() => {
              setIsLocalMoveInPromptOpen(false);
              setIsLocalMoveInInfoOpen(true);
            }}
            onDismissLocalMoveIn={dismissLocalMoveIn}
          />
        )}

        {activeTab === 'library' && (
          <LibraryTab
            activeDocIds={activeDocIds}
            onToggleDoc={handleToggleDoc}
            onBack={() => setActiveTab('chat')}
            onDocDeleted={handleDocDeleted}
          />
        )}

        {activeTab === 'graph' && isAdmin && (
          <KnowledgeGraphTab
            memoire={memoire}
            regles={regles}
            liens={liens}
            synonymes={synonymes}
            onBack={() => setActiveTab('chat')}
            conceptsCount={Object.keys(memoire).length}
            rulesCount={Object.values(regles).reduce((acc, l) => acc + l.length, 0)}
            isAgentActive={isAgentActive}
            onAddDefinition={(s, d) => {
              const nowIso = new Date().toISOString();
              setMemoire(prev => {
                const copy = { ...prev };
                const current = copy[s] ? [...copy[s]] : [];
                current.unshift({
                  def: d,
                  poids: 0.85,
                  hits: 1,
                  source: 'manuel',
                  last_used: nowIso,
                  created: nowIso,
                });
                copy[s] = current;
                return copy;
              });
            }}
            onDeleteConcept={s => {
              setMemoire(prev => {
                const copy = { ...prev };
                delete copy[s];
                return copy;
              });
            }}
            onAdjustWeight={handleAdjustWeight}
            onAdjustHits={handleAdjustHits}
            onAddLink={handleAddLink}
            onDeleteLink={handleDeleteLink}
            onAskQuestionAbout={s => {
              setActiveTab('chat');
              handleProcessUserMessage(`c'est quoi ${s} ?`);
            }}
          />
        )}

        {activeTab === 'rules' && isAdmin && (
          <RulesTab
            memoire={memoire}
            regles={regles}
            liens={liens}
            synonymes={synonymes}
            onBack={() => setActiveTab('chat')}
            onAddRule={handleAddRule}
            onDeleteRule={handleDeleteRule}
          />
        )}

        {activeTab === 'tools' && (
          <ToolsTab
            config={config}
            onBack={() => setActiveTab('chat')}
            onSaveToMemory={(sujet, def) => {
              const nowIso = new Date().toISOString();
              setMemoire(prev => ({
                ...prev,
                [sujet]: [
                  {
                    def,
                    poids: 0.85,
                    hits: 1,
                    source: 'auto',
                    last_used: nowIso,
                    created: nowIso,
                  },
                ],
              }));
            }}
          />
        )}

        {activeTab === 'sessions' && isAdmin && (
          <SessionsTab
            sessions={sessions}
            activeSession={config.activeSession}
            onSelectSession={handleSelectSession}
            onCreateSession={handleCreateSession}
            memoire={memoire}
            regles={regles}
            liens={liens}
            synonymes={synonymes}
            onBack={() => setActiveTab('chat')}
            onUpdateMemory={(newM, newR) => {
              setMemoire(newM);
              setRegles(newR);
            }}
            onImportFullBackup={data => {
              setMemoire(data.memoire);
              setRegles(data.regles);
              setLiens(data.liens);
            }}
            groqApiKey={config.groqApiKey}
            groqModel={config.groqModel}
            onPushMemoryToServer={handlePushMemoryToServer}
            onPullMemoryFromServer={handlePullMemoryFromServer}
          />
        )}

        {activeTab === 'workspace' && isAdmin && (
          <CodeWorkspaceTab isAdmin={isAdmin} onBack={() => setActiveTab('chat')} />
        )}

        {activeTab === 'identity' && isAdmin && (
          <IdentityTab
            isAdmin={isAdmin}
            onBack={() => setActiveTab('chat')}
            onIdentitySnapshotChange={handleIdentitySnapshotChange}
            onIdentityUpdated={handleIdentityUpdated}
          />
        )}

        {activeTab === 'feedbacks' && isAdmin && (
          <FeedbacksTab isAdmin={isAdmin} onBack={() => setActiveTab('chat')} />
        )}

        {activeTab === 'memory' && isAdmin && (
          <MemoryTab isAdmin={isAdmin} onBack={() => setActiveTab('chat')} />
        )}

        {!isAdmin && isLocalMoveInInfoOpen && (
          <div className="absolute inset-0 z-40 flex min-h-0 bg-[#050508]">
            <LocalMoveInPage
              onBack={() => {
                setIsLocalMoveInInfoOpen(false);
                setIsLocalMoveInPromptOpen(true);
              }}
            />
          </div>
        )}
      </main>

      {/* Menu d'actions (Admin uniquement) */}
      {isAdmin && (
        <ActionMenuModal
          isOpen={isActionsModalOpen}
          onClose={() => setIsActionsModalOpen(false)}
          onSelectAction={(cmd, immediate) => {
            if (immediate) {
              handleProcessUserMessage(cmd);
            } else {
              setActiveTab('chat');
              setChatPrefill(cmd);
            }
          }}
        />
      )}

      {/* Paramètres (Admin uniquement) */}
      {isAdmin && (
        <SettingsModal
          isOpen={isSettingsModalOpen}
          onClose={() => setIsSettingsModalOpen(false)}
          config={config}
          onSaveConfig={updates => {
            const tokenChanged =
              updates.adminToken !== undefined &&
              updates.adminToken.trim() !== (config.adminToken || '').trim();
            setConfig(prev => {
              const next = { ...prev, ...updates };
              try {
                localStorage.setItem('kaderbot_config', JSON.stringify(next));
              } catch {}
              return next;
            });
            if (updates.soundEnabled === false) {
              stopTtsSpeech();
            }
            if (isAdmin && tokenChanged) {
              lockAdmin();
            }
          }}
          onPushMemoryToServer={handlePushMemoryToServer}
          onPullMemoryFromServer={handlePullMemoryFromServer}
        />
      )}

      {/* Panneau inférieur de pièce jointe (Public et Admin) */}
      <AttachSheet
        isOpen={isAttachSheetOpen}
        onClose={() => setIsAttachSheetOpen(false)}
        onOpenLibrary={() => setActiveTab('library')}
        onFileAdded={handleAttachFileAdded}
      />

      {/* Écran d'authentification administrateur (?admin=true tant que non authentifié, désactivé dans l'APK mobile) */}
      {!isMobileNative && hasAdminUrlParam && !isAdmin && (
        <AdminAuthScreen
          savedToken={config.adminToken || ''}
          onAuthenticated={handleAdminAuthenticated}
          onExitToPublic={exitToPublic}
        />
      )}
    </div>
  );
}
