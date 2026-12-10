import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Filter,
  Globe,
  MessageSquare,
  RefreshCw,
  Save,
  Search,
  Send,
  Smartphone,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import {
  AdminFeedbackStatus,
  deleteFeedbackItem,
  FeedbackRating,
  FeedbackRecord,
  FeedbackStatus,
  fetchAdminFeedbacks,
  fetchAdminFeedbackStatus,
  updateFeedbackReview,
} from '../services/feedbackService';
import { searchRecords } from '../services/miniSearch';

interface FeedbacksTabProps {
  isAdmin: boolean;
  onBack: () => void;
}

export const FeedbacksTab: React.FC<FeedbacksTabProps> = ({ isAdmin, onBack }) => {
  const [statusInfo, setStatusInfo] = useState<AdminFeedbackStatus | null>(null);
  const [feedbacks, setFeedbacks] = useState<FeedbackRecord[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const [ratingFilter, setRatingFilter] = useState<'all' | FeedbackRating>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoadingData(true);
    setDataError(null);

    try {
      const status = await fetchAdminFeedbackStatus();
      setStatusInfo(status);

      if (status.supabase.ready && status.supabase.tableReady) {
        const items = await fetchAdminFeedbacks(200);
        setFeedbacks(items);
      } else {
        setFeedbacks([]);
      }
    } catch (err: any) {
      setDataError(err?.message || 'Impossible de charger les feedbacks depuis Supabase.');
    } finally {
      setIsLoadingData(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const stats = useMemo(() => {
    const total = feedbacks.length;
    const up = feedbacks.filter(f => f.rating === 'up').length;
    const down = feedbacks.filter(f => f.rating === 'down').length;
    const unread = feedbacks.filter(f => f.status === 'new').length;
    return { total, up, down, unread };
  }, [feedbacks]);

  const filteredFeedbacks = useMemo(() => {
    const searchedFeedbacks = searchRecords(
      feedbacks.map(item => ({
        ...item,
        id: item.id,
        title: item.userPrompt || '',
        text: `${item.assistantResponse}\n${item.comment || ''}\n${item.adminNote || ''}\n${item.model || ''}`,
      })),
      searchQuery,
      { fields: ['title', 'text'] }
    );
    return searchedFeedbacks.filter(item => {
      if (ratingFilter !== 'all' && item.rating !== ratingFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      return true;
    });
  }, [feedbacks, ratingFilter, statusFilter, searchQuery]);

  if (!isAdmin) return null;

  const handleCopySql = async () => {
    if (!statusInfo?.setupSql) return;
    try {
      await navigator.clipboard.writeText(statusInfo.setupSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {}
  };

  const handleChangeStatus = async (item: FeedbackRecord, nextStatus: FeedbackStatus) => {
    setBusyId(item.id);
    setDataError(null);
    try {
      const updated = await updateFeedbackReview(item.id, {
        status: nextStatus,
        adminNote: item.adminNote || '',
      });
      setFeedbacks(prev => prev.map(f => (f.id === item.id ? updated : f)));
    } catch (err: any) {
      setDataError(err?.message || 'Impossible de mettre à jour le statut.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNote = async (item: FeedbackRecord) => {
    setBusyId(item.id);
    setDataError(null);
    try {
      const nextStatus: FeedbackStatus = item.status === 'new' ? 'reviewed' : item.status;
      const updated = await updateFeedbackReview(item.id, {
        status: nextStatus,
        adminNote: noteDraft,
      });
      setFeedbacks(prev => prev.map(f => (f.id === item.id ? updated : f)));
      setEditingNoteId(null);
      setNoteDraft('');
    } catch (err: any) {
      setDataError(err?.message || 'Impossible de sauvegarder la note.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    setDataError(null);
    try {
      await deleteFeedbackItem(id);
      setFeedbacks(prev => prev.filter(f => f.id !== id));
    } catch (err: any) {
      setDataError(err?.message || 'Impossible de supprimer ce feedback.');
    } finally {
      setBusyId(null);
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const supabaseReady = Boolean(statusInfo?.supabase.ready && statusInfo?.supabase.tableReady);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#050508] text-gray-100 overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-4 sm:px-6 py-3 border-b border-gray-800/80 bg-[#090B10]/95 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-800 text-gray-300 hover:text-white transition"
            title="Retour au chat"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2 truncate">
              <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Feedbacks Utilisateurs</span>
            </h2>
            <p className="text-[11px] text-gray-400 truncate">
              Stockage persistant Supabase + alertes Telegram en temps réel
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {statusInfo && (
            <>
              <span
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border ${
                  supabaseReady
                    ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-950/50 border-amber-500/30 text-amber-300'
                }`}
              >
                <Database className="w-3 h-3" />
                {supabaseReady ? 'Supabase connecté' : 'Supabase à finaliser'}
              </span>

              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border ${
                  statusInfo.telegram.configured
                    ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300'
                    : 'bg-amber-950/50 border-amber-500/30 text-amber-300'
                }`}
              >
                <Send className="w-3 h-3" />
                {statusInfo.telegram.configured
                  ? `Telegram actif (${statusInfo.telegram.chatCount})`
                  : 'Telegram non configuré'}
              </span>
            </>
          )}

          <button
            type="button"
            disabled={isLoadingData}
            onClick={() => void loadAll()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-800 text-xs text-gray-300 hover:text-white transition disabled:opacity-50"
            title="Actualiser"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        <div className="max-w-5xl mx-auto space-y-4">
          {/* Setup / Diagnostic card when Supabase is not ready */}
          {statusInfo && !supabaseReady && (
            <div className="p-5 rounded-2xl bg-[#090B10] border border-amber-500/30 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4 text-amber-300" />
                </div>
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-semibold text-white">
                    Finaliser le branchement Supabase
                  </h3>
                  {statusInfo.supabase.error && (
                    <p className="text-xs text-amber-200/90 leading-relaxed">
                      {statusInfo.supabase.error}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-[#050508] border border-gray-800 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-gray-300">SUPABASE_URL</span>
                  <span
                    className={`text-[11px] font-medium ${
                      statusInfo.supabase.urlConfigured ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {statusInfo.supabase.urlConfigured ? 'OK' : 'Manquante'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[#050508] border border-gray-800 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-gray-300">SUPABASE_SECRET_KEY</span>
                  <span
                    className={`text-[11px] font-medium ${
                      statusInfo.supabase.secretConfigured ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {statusInfo.supabase.secretConfigured ? 'OK' : 'Manquante'}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[#050508] border border-gray-800 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-gray-300">Table feedbacks</span>
                  <span
                    className={`text-[11px] font-medium ${
                      statusInfo.supabase.tableReady ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {statusInfo.supabase.tableReady ? 'Prête' : 'À vérifier'}
                  </span>
                </div>
              </div>

              {statusInfo.setupSql && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-gray-300 font-medium">
                      Script SQL à exécuter une seule fois dans Supabase → SQL Editor :
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopySql()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-700 text-[11px] text-gray-200 transition"
                    >
                      {copiedSql ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-emerald-300">Copié</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copier le script SQL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="p-3 rounded-xl bg-[#050508] border border-gray-800 text-[11px] text-gray-300 font-mono overflow-x-auto max-h-48">
                    {statusInfo.setupSql}
                  </pre>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isLoadingData}
                  onClick={() => void loadAll()}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
                  Tester la connexion Supabase
                </button>
              </div>
            </div>
          )}

          {/* Stats row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90">
              <div className="text-[11px] text-gray-400">Total retours</div>
              <div className="text-xl font-bold text-white mt-0.5">{stats.total}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#090B10] border border-emerald-500/20">
              <div className="text-[11px] text-emerald-300 flex items-center gap-1">
                <ThumbsUp className="w-3 h-3" /> Positifs
              </div>
              <div className="text-xl font-bold text-emerald-400 mt-0.5">{stats.up}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#090B10] border border-rose-500/20">
              <div className="text-[11px] text-rose-300 flex items-center gap-1">
                <ThumbsDown className="w-3 h-3" /> À améliorer
              </div>
              <div className="text-xl font-bold text-rose-400 mt-0.5">{stats.down}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#090B10] border border-amber-500/20">
              <div className="text-[11px] text-amber-300 flex items-center gap-1">
                <Clock className="w-3 h-3" /> Nouveaux
              </div>
              <div className="text-xl font-bold text-amber-400 mt-0.5">{stats.unread}</div>
            </div>
          </div>

          {/* Filters */}
          <div className="p-3 rounded-2xl bg-[#090B10] border border-gray-800/90 flex flex-col sm:flex-row gap-2.5 sm:items-center justify-between">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Filter className="w-3.5 h-3.5 text-gray-400 mr-1" />
              {(['all', 'up', 'down'] as const).map(val => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRatingFilter(val)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                    ratingFilter === val
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {val === 'all' ? 'Tous' : val === 'up' ? '👍 Positifs' : '👎 Négatifs'}
                </button>
              ))}

              <span className="text-gray-700 mx-1">|</span>

              {(['all', 'new', 'reviewed', 'resolved'] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                    statusFilter === st
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                  }`}
                >
                  {st === 'all'
                    ? 'Tous statuts'
                    : st === 'new'
                    ? 'Nouveaux'
                    : st === 'reviewed'
                    ? 'Vus'
                    : 'Résolus'}
                </button>
              ))}
            </div>

            <div className="relative sm:w-64">
              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Rechercher..."
                className="w-full bg-[#050508] border border-gray-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>
          </div>

          {dataError && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="break-all">{dataError}</span>
            </div>
          )}

          {isLoadingData ? (
            <div className="p-10 text-center text-xs text-gray-400">
              Chargement des retours depuis Supabase...
            </div>
          ) : filteredFeedbacks.length === 0 ? (
            <div className="p-10 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
              {supabaseReady
                ? 'Aucun feedback ne correspond à ces filtres pour le moment.'
                : 'Configure Supabase ci-dessus pour afficher et gérer les feedbacks utilisateurs.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredFeedbacks.map(item => {
                const isUp = item.rating === 'up';
                const isBusy = busyId === item.id;
                const isEditingNote = editingNoteId === item.id;

                return (
                  <div
                    key={item.id}
                    className={`p-4 rounded-2xl bg-[#090B10] border transition space-y-3 ${
                      item.status === 'new'
                        ? isUp
                          ? 'border-emerald-500/30'
                          : 'border-rose-500/40'
                        : 'border-gray-800/80'
                    }`}
                  >
                    {/* Meta bar */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold ${
                            isUp
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                          }`}
                        >
                          {isUp ? (
                            <ThumbsUp className="w-3 h-3" />
                          ) : (
                            <ThumbsDown className="w-3 h-3" />
                          )}
                          {isUp ? 'Utile' : 'À améliorer'}
                        </span>

                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] bg-gray-900 border border-gray-800 text-gray-300">
                          {item.platform === 'android' ? (
                            <Smartphone className="w-3 h-3 text-cyan-400" />
                          ) : (
                            <Globe className="w-3 h-3 text-indigo-400" />
                          )}
                          {item.platform === 'android' ? 'Android APK' : 'Web'}
                        </span>

                        {item.model && (
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-mono bg-gray-900 border border-gray-800 text-gray-400">
                            {item.model}
                          </span>
                        )}

                        <span className="text-[11px] text-gray-500">
                          {formatDate(item.createdAt)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={item.status}
                          disabled={isBusy}
                          onChange={e =>
                            void handleChangeStatus(item, e.target.value as FeedbackStatus)
                          }
                          className="bg-[#050508] border border-gray-800 rounded-lg px-2 py-1 text-[11px] text-gray-200 focus:outline-none focus:border-emerald-500/50"
                        >
                          <option value="new">Nouveau</option>
                          <option value="reviewed">Vu</option>
                          <option value="resolved">Résolu</option>
                        </select>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.id)}
                          className="p-1.5 rounded-lg bg-gray-900 hover:bg-rose-950/60 border border-gray-800 hover:border-rose-500/30 text-gray-400 hover:text-rose-300 transition"
                          title="Supprimer ce feedback"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Comment if provided */}
                    {item.comment && (
                      <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/25 text-xs text-amber-100">
                        <span className="font-semibold text-amber-300">Commentaire : </span>
                        {item.comment}
                      </div>
                    )}

                    {/* Prompt & Response context */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-[#050508] border border-gray-800/80 space-y-1">
                        <div className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">
                          Question utilisateur
                        </div>
                        <p className="text-gray-200 whitespace-pre-wrap break-words line-clamp-5">
                          {item.userPrompt || '(non disponible)'}
                        </p>
                      </div>
                      <div className="p-3 rounded-xl bg-[#050508] border border-gray-800/80 space-y-1">
                        <div className="text-[10px] uppercase tracking-wider text-gray-500 font-semibold">
                          Réponse XHYBRIS Nova
                        </div>
                        <p className="text-gray-300 whitespace-pre-wrap break-words line-clamp-5">
                          {item.assistantResponse}
                        </p>
                      </div>
                    </div>

                    {/* Admin Note */}
                    <div className="pt-1">
                      {isEditingNote ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={noteDraft}
                            onChange={e => setNoteDraft(e.target.value)}
                            placeholder="Note interne (ex: prompt système ajusté)..."
                            maxLength={1000}
                            className="flex-1 bg-[#050508] border border-gray-700 rounded-xl px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-emerald-500/50"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveNote(item)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Enregistrer
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(null);
                              setNoteDraft('');
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-gray-900 border border-gray-800 text-xs text-gray-400 hover:text-white"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="text-gray-400">
                            {item.adminNote ? (
                              <span className="inline-flex items-center gap-1.5 text-cyan-300">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                Note : {item.adminNote}
                              </span>
                            ) : (
                              <span className="text-gray-600">Aucune note interne</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(item.id);
                              setNoteDraft(item.adminNote || '');
                            }}
                            className="text-emerald-400 hover:text-emerald-300 font-medium"
                          >
                            {item.adminNote ? 'Modifier la note' : '+ Ajouter une note'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
