import React, { useState, useRef, useEffect } from 'react';
import {
  Loader2,
  Trash2,
  Check,
  History,
  Plus,
  X,
  MessageSquare,
  Clock,
  Pencil,
  Search,
  Wrench,
  ShieldCheck,
  Library,
  Download,
  FileCode,
  BookOpen,
} from 'lucide-react';
import { ChatThread } from '../../types/kaderbot';
import { searchRecords } from '../../services/miniSearch';
import { apiService } from '../../services/apiService';

export interface AdminMenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  badgeDot?: boolean;
  badgeTitle?: string;
}

interface ChatHistoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  threads?: ChatThread[];
  activeThreadId?: string | null;
  onSelectThread?: (threadId: string) => void;
  onNewThread?: () => void;
  onDeleteThread?: (threadId: string) => void;
  onRenameThread?: (threadId: string, newTitle: string) => void;
  onOpenLibrary?: () => void;
  onOpenTools?: () => void;
}

const formatThreadDate = (isoStr: string) => {
  try {
    const d = new Date(isoStr);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    if (isToday) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) {
      return 'Hier';
    }
    return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
};

export const ChatHistoryDrawer: React.FC<ChatHistoryDrawerProps> = ({
  isOpen,
  onClose,
  threads = [],
  activeThreadId = null,
  onSelectThread,
  onNewThread,
  onDeleteThread,
  onRenameThread,
  onOpenLibrary,
  onOpenTools,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingThreadId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingThreadId]);

  if (!isOpen) return null;

  const handleSaveRename = (threadId: string) => {
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameThread?.(threadId, trimmed);
    }
    setEditingThreadId(null);
  };

  const filteredThreads = searchRecords(
    (threads || []).map(thread => ({
      ...thread,
      id: thread.id,
      title: thread.title || '',
      text: thread.messages.map(message => message.text).join('\n'),
    })),
    searchQuery,
    { fields: ['title', 'text'] }
  );

  return (
    <div className="absolute inset-0 z-50 flex">
      {/* Backdrop overlay */}
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
      />

      {/* Drawer content panel */}
      <div className="relative w-full max-w-[300px] sm:max-w-xs bg-[#090B10] border-r border-gray-800 flex flex-col h-full shadow-2xl z-10 animate-in slide-in-from-left duration-200">
        {/* Drawer Header */}
        <div className="p-3.5 border-b border-gray-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
            <History className="w-4 h-4 text-emerald-400" />
            <span>Discussions ({threads?.length || 0})</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* "Bibliothèque" et "Atelier Texte" */}
        {(onOpenLibrary || onOpenTools) && (
          <div className="p-3 border-b border-gray-800/80 space-y-2">
            {onOpenLibrary && (
              <button
                onClick={() => {
                  onClose();
                  onOpenLibrary();
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-gray-200 font-bold text-xs transition active:scale-98"
              >
                <Library className="w-4 h-4 text-emerald-400" />
                <span>Bibliothèque</span>
              </button>
            )}
            {onOpenTools && (
              <button
                onClick={() => {
                  onClose();
                  onOpenTools();
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-gray-200 font-bold text-xs transition active:scale-98"
              >
                <Wrench className="w-4 h-4 text-emerald-400" />
                <span>Atelier Texte</span>
              </button>
            )}
          </div>
        )}

        {/* "+ Nouvelle discussion" Button (ChatGPT style) */}
        <div className="p-3 border-b border-gray-800/80">
          <button
            onClick={() => {
              onNewThread?.();
              onClose();
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-md shadow-emerald-950/40 transition active:scale-98"
          >
            <Plus className="w-4 h-4" />
            <span>Nouvelle discussion</span>
          </button>
        </div>

        {/* Search Input Bar (Feature 2) */}
        <div className="px-3 py-2 border-b border-gray-800/80 bg-[#07090F]/70">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Rechercher une discussion..."
              className="w-full bg-[#121622] border border-gray-800 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/50 transition shadow-inner"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-gray-500 hover:text-white"
                title="Effacer la recherche"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Threads List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5 overscroll-contain">
          {(!threads || threads.length === 0) ? (
            <div className="py-12 text-center text-gray-500 text-xs px-4">
              <MessageSquare className="w-8 h-8 text-gray-700 mx-auto mb-2 opacity-50" />
              <p className="font-semibold text-gray-400">Aucune discussion</p>
              <p className="mt-1 text-[11px] text-gray-500">
                Posez votre première question pour sauvegarder automatiquement ce fil !
              </p>
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="py-10 text-center text-gray-500 text-xs px-4">
              <Search className="w-7 h-7 text-gray-700 mx-auto mb-2 opacity-60" />
              <p className="font-semibold text-gray-400">Aucun résultat trouvé</p>
              <p className="mt-1 text-[11px] text-gray-500">
                Aucune discussion ne correspond à « {searchQuery} »
              </p>
            </div>
          ) : (
            filteredThreads.map(thread => {
              const isActive = thread.id === activeThreadId;
              const isEditing = editingThreadId === thread.id;
              const dateStr = formatThreadDate(thread.updatedAt || thread.createdAt);
              return (
                <div
                  key={thread.id}
                  onClick={() => {
                    if (isEditing) return;
                    onSelectThread?.(thread.id);
                    onClose();
                  }}
                  className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl transition border text-left ${
                    isActive
                      ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-200 shadow-sm'
                      : 'bg-gray-900/60 hover:bg-gray-800/90 border-gray-800/80 text-gray-300 hover:text-white'
                  }`}
                >
                  {isEditing ? (
                    <div
                      onClick={e => e.stopPropagation()}
                      className="flex items-center gap-1.5 w-full"
                    >
                      <input
                        ref={editInputRef}
                        type="text"
                        value={editingTitle}
                        onChange={e => setEditingTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') handleSaveRename(thread.id);
                          if (e.key === 'Escape') setEditingThreadId(null);
                        }}
                        className="flex-1 bg-[#161B26] border border-emerald-500/60 rounded-md px-2 py-1 text-xs text-white focus:outline-none"
                        placeholder="Nouveau titre..."
                      />
                      <button
                        onClick={() => handleSaveRename(thread.id)}
                        className="p-1.5 rounded-md bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 transition"
                        title="Valider le renommage"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setEditingThreadId(null)}
                        className="p-1.5 rounded-md hover:bg-gray-800 text-gray-400 transition"
                        title="Annuler"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1 cursor-pointer">
                        <div className="flex items-center gap-1.5">
                          <MessageSquare
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isActive ? 'text-emerald-400' : 'text-gray-500 group-hover:text-gray-300'
                            }`}
                          />
                          <p className="text-xs font-semibold truncate leading-tight">
                            {thread.title}
                          </p>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-gray-500">
                          <Clock className="w-2.5 h-2.5 text-gray-600" />
                          <span>{dateStr}</span>
                          <span>·</span>
                          <span>
                            {thread.messages.filter(m => m.author === 'Toi').length} msg
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {confirmingDeleteId === thread.id ? (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="flex items-center gap-1 bg-rose-950/80 border border-rose-700/60 px-2 py-0.5 rounded-lg text-[11px] text-rose-200"
                          >
                            <span>Supprimer ?</span>
                            <button
                              onClick={() => {
                                onDeleteThread?.(thread.id);
                                setConfirmingDeleteId(null);
                              }}
                              className="p-1 hover:bg-rose-600/50 rounded text-rose-100 font-bold transition"
                              title="Confirmer la suppression"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setConfirmingDeleteId(null)}
                              className="p-1 hover:bg-gray-800 rounded text-gray-400 transition"
                              title="Annuler"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            {/* Rename button (Feature 1 - icône de crayon) */}
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                setEditingThreadId(thread.id);
                                setEditingTitle(thread.title);
                              }}
                              className="opacity-60 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-gray-700/80 hover:text-cyan-300 text-gray-400 transition active:scale-90"
                              title="Modifier le titre de la discussion"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>

                            {/* Trash can delete button (Requirement 5) */}
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                setConfirmingDeleteId(thread.id);
                              }}
                              className="opacity-60 group-hover:opacity-100 p-1.5 rounded-lg hover:bg-rose-950/60 hover:text-rose-400 text-gray-500 transition active:scale-90"
                              title="Supprimer la discussion"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

interface ChatAdminDrawerProps {
  isAdmin: boolean;
  isOpen: boolean;
  onClose?: () => void;
  adminMenuItems?: AdminMenuItem[];
}

export const ChatAdminDrawer: React.FC<ChatAdminDrawerProps> = ({
  isAdmin,
  isOpen,
  onClose,
  adminMenuItems = [],
}) => {
  const [downloadingArtifact, setDownloadingArtifact] = useState<'zip' | 'markdown' | 'readme' | null>(null);
  const [artifactDownloadStatus, setArtifactDownloadStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  if (!isAdmin || !isOpen) return null;

  const handleDownloadAdminArtifact = async (kind: 'zip' | 'markdown' | 'readme') => {
    if (!isAdmin || downloadingArtifact) return;
    setDownloadingArtifact(kind);
    setArtifactDownloadStatus(null);
    try {
      const blob =
        kind === 'zip'
          ? await apiService.downloadAdminArtifactZip()
          : kind === 'markdown'
            ? await apiService.downloadAdminArtifactMarkdown()
            : await apiService.downloadAdminReadme();
      const filename =
        kind === 'zip'
          ? 'kaderbot_projet_complet.zip'
          : kind === 'markdown'
            ? 'kaderbot_code_source_complet.md'
            : 'README.md';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setArtifactDownloadStatus({
        type: 'success',
        message: `${filename} téléchargé.`,
      });
    } catch (err: any) {
      setArtifactDownloadStatus({
        type: 'error',
        message: err?.message || 'Échec du téléchargement.',
      });
    } finally {
      setDownloadingArtifact(null);
    }
  };

  return (
    <div className="absolute inset-0 z-50 flex justify-end">
      <div
        onClick={() => onClose?.()}
        className="absolute inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
      />
      <div className="relative w-full max-w-[300px] sm:max-w-xs bg-[#090B10] border-l border-gray-800 flex flex-col h-full shadow-2xl z-10 animate-in slide-in-from-right duration-200">
        <div className="p-3.5 border-b border-gray-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white font-bold text-xs sm:text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Espace admin</span>
          </div>
          <button
            type="button"
            onClick={() => onClose?.()}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2 overscroll-contain">
          {(adminMenuItems || []).map(item => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-gray-900/70 hover:bg-gray-800/90 border border-gray-800/80 hover:border-emerald-500/40 text-gray-200 hover:text-white text-xs font-semibold transition active:scale-[0.98] text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-emerald-400 shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
              </div>
              {item.badgeDot && (
                <span
                  className="w-2.5 h-2.5 rounded-full bg-rose-500 shrink-0 shadow-[0_0_8px_rgba(244,63,94,0.85)] animate-pulse"
                  title={item.badgeTitle || 'Modification non synchronisée avec Supabase'}
                  aria-label={item.badgeTitle || 'Modification non synchronisée avec Supabase'}
                />
              )}
            </button>
          ))}

          <div className="pt-3 mt-3 border-t border-gray-800/80 space-y-2">
            <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
              Téléchargement fichiers
            </p>
            <button
              type="button"
              disabled={downloadingArtifact !== null}
              onClick={() => void handleDownloadAdminArtifact('zip')}
              className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-indigo-950/40 hover:bg-indigo-900/50 disabled:opacity-50 border border-indigo-500/30 hover:border-indigo-400/50 text-indigo-100 text-xs font-semibold transition active:scale-[0.98] text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {downloadingArtifact === 'zip' ? (
                  <Loader2 className="w-4 h-4 text-indigo-300 animate-spin shrink-0" />
                ) : (
                  <Download className="w-4 h-4 text-indigo-300 shrink-0" />
                )}
                <span className="truncate">
                  {downloadingArtifact === 'zip' ? 'Génération ZIP...' : 'Projet complet (.ZIP)'}
                </span>
              </div>
            </button>

            <button
              type="button"
              disabled={downloadingArtifact !== null}
              onClick={() => void handleDownloadAdminArtifact('markdown')}
              className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-950/40 hover:bg-emerald-900/50 disabled:opacity-50 border border-emerald-500/30 hover:border-emerald-400/50 text-emerald-100 text-xs font-semibold transition active:scale-[0.98] text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {downloadingArtifact === 'markdown' ? (
                  <Loader2 className="w-4 h-4 text-emerald-300 animate-spin shrink-0" />
                ) : (
                  <FileCode className="w-4 h-4 text-emerald-300 shrink-0" />
                )}
                <span className="truncate">
                  {downloadingArtifact === 'markdown'
                    ? 'Génération Markdown...'
                    : 'Code source complet (.MD)'}
                </span>
              </div>
            </button>

            <button
              type="button"
              disabled={downloadingArtifact !== null}
              onClick={() => void handleDownloadAdminArtifact('readme')}
              className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-cyan-950/40 hover:bg-cyan-900/50 disabled:opacity-50 border border-cyan-500/30 hover:border-cyan-400/50 text-cyan-100 text-xs font-semibold transition active:scale-[0.98] text-left"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {downloadingArtifact === 'readme' ? (
                  <Loader2 className="w-4 h-4 text-cyan-300 animate-spin shrink-0" />
                ) : (
                  <BookOpen className="w-4 h-4 text-cyan-300 shrink-0" />
                )}
                <span className="truncate">
                  {downloadingArtifact === 'readme'
                    ? 'Téléchargement README...'
                    : 'Documentation (README.md)'}
                </span>
              </div>
            </button>

            {artifactDownloadStatus && (
              <p
                className={`px-2 py-1.5 rounded-lg text-[11px] leading-snug border ${
                  artifactDownloadStatus.type === 'success'
                    ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-950/50 border-rose-500/30 text-rose-300'
                }`}
              >
                {artifactDownloadStatus.message}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
