import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Brain,
  Check,
  Clock,
  Copy,
  Database,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  EpisodicMemoryRecord,
  LongTermMemoryCategory,
  LongTermMemoryRecord,
  MemoryLayerName,
  SupabaseMemoryStatus,
  WorkingMemoryRecord,
} from '../types/memory';
import { apiService } from '../services/apiService';
import {
  consolidateEpisodicMemoriesLocal,
  deleteLocalMemoryRecord,
  getLocalLayeredMemorySnapshot,
  getMemoryProfileKey,
  setMemoryProfileKey,
  syncLayeredMemoryWithSupabase,
  upsertEpisodicMemoryLocal,
  upsertLongTermMemoryLocal,
} from '../services/layeredMemoryService';
import { searchRecords } from '../services/miniSearch';
import { CATEGORY_LABELS, mergeLayerItems } from './memory/memoryDisplay';
import { WorkingMemoryList } from './memory/WorkingMemoryList';
import { EpisodicMemoryList } from './memory/EpisodicMemoryList';
import { LongTermMemoryPanel } from './memory/LongTermMemoryPanel';

interface MemoryTabProps {
  isAdmin: boolean;
  onBack: () => void;
}

export const MemoryTab: React.FC<MemoryTabProps> = ({ isAdmin, onBack }) => {
  const [activeLayer, setActiveLayer] = useState<MemoryLayerName>('long_term');
  const [profileKey, setProfileKeyState] = useState<string>(() => getMemoryProfileKey());
  const [profileInput, setProfileInput] = useState<string>(() => getMemoryProfileKey());

  const [workingList, setWorkingList] = useState<WorkingMemoryRecord[]>([]);
  const [episodicList, setEpisodicList] = useState<EpisodicMemoryRecord[]>([]);
  const [longTermList, setLongTermList] = useState<LongTermMemoryRecord[]>([]);

  const [supabaseStatus, setSupabaseStatus] = useState<SupabaseMemoryStatus | null>(null);
  const [setupSql, setSetupSql] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isConsolidating, setIsConsolidating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | LongTermMemoryCategory>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const [localSnap, remoteData] = await Promise.all([
        getLocalLayeredMemorySnapshot(profileKey),
        apiService.getAdminLayeredMemory(profileKey).catch((err: any) => ({
          supabaseReady: false,
          supabase: {
            urlConfigured: false,
            publishableConfigured: false,
            secretConfigured: false,
            ready: false,
            tablesReady: { working: false, episodic: false, longTerm: false },
            error: err?.message || 'Serveur inaccessible.',
          } as SupabaseMemoryStatus,
          setupSql: '',
          working: [] as WorkingMemoryRecord[],
          episodic: [] as EpisodicMemoryRecord[],
          longTerm: [] as LongTermMemoryRecord[],
        })),
      ]);

      setSupabaseStatus(remoteData.supabase || null);
      if (remoteData.setupSql) setSetupSql(remoteData.setupSql);

      const mergedWorking = mergeLayerItems(localSnap.working, remoteData.working || [])
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      const mergedEpisodic = mergeLayerItems(localSnap.episodic, remoteData.episodic || [])
        .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
      const mergedLongTerm = mergeLayerItems(localSnap.longTerm, remoteData.longTerm || [])
        .sort((a, b) => {
          if (Boolean(b.pinned) !== Boolean(a.pinned)) return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
          if (b.importance !== a.importance) return b.importance - a.importance;
          return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        });

      setWorkingList(mergedWorking);
      setEpisodicList(mergedEpisodic);
      setLongTermList(mergedLongTerm);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Impossible de charger la mémoire.');
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, profileKey]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredWorking = useMemo(() => {
    return searchRecords(
      workingList.map(item => ({
        ...item,
        id: item.id,
        title: `${item.activeGoal} ${item.activeEntities.join(' ')}`,
        text: item.scratchpad.join('\n'),
      })),
      searchQuery,
      { fields: ['title', 'text'] }
    );
  }, [workingList, searchQuery]);

  const filteredEpisodic = useMemo(() => {
    return searchRecords(
      episodicList.map(item => ({
        ...item,
        id: item.id,
        title: `${item.threadTitle} ${item.topics.join(' ')}`,
        text: `${item.summary}\n${item.outcome || ''}`,
      })),
      searchQuery,
      { fields: ['title', 'text'] }
    );
  }, [episodicList, searchQuery]);

  const filteredLongTerm = useMemo(() => {
    const searched = searchRecords(
      longTermList.map(item => ({
        ...item,
        id: item.id,
        title: `${item.subject} ${CATEGORY_LABELS[item.category] || item.category}`,
        text: item.content,
      })),
      searchQuery,
      { fields: ['title', 'text'] }
    );
    return searched.filter(item => categoryFilter === 'all' || item.category === categoryFilter);
  }, [longTermList, searchQuery, categoryFilter]);

  if (!isAdmin) return null;

  const supabaseReady = Boolean(supabaseStatus?.ready);

  const handleSyncNow = async () => {
    setIsSyncing(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await syncLayeredMemoryWithSupabase(profileKey);
      if (res.synced) {
        setStatusMessage('Synchronisation locale ↔ Supabase réussie.');
      } else {
        setErrorMessage(res.error || 'Synchronisation Supabase impossible pour le moment.');
      }
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Erreur lors de la synchronisation.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConsolidate = async () => {
    setIsConsolidating(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await consolidateEpisodicMemoriesLocal(profileKey);
      setStatusMessage(
        res.promotedCount > 0
          ? `${res.promotedCount} thème(s) récurrent(s) consolidé(s) en mémoire long terme.`
          : 'Aucun nouveau thème récurrent à consolider pour le moment.'
      );
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Erreur lors de la consolidation.');
    } finally {
      setIsConsolidating(false);
    }
  };

  const handleApplyProfileKey = () => {
    const next = setMemoryProfileKey(profileInput);
    setProfileKeyState(next);
    setProfileInput(next);
    setStatusMessage(`Profil mémoire actif : « ${next} »`);
  };

  const handleCopySql = async () => {
    if (!setupSql) return;
    try {
      await navigator.clipboard.writeText(setupSql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
    } catch {}
  };

  const handleAddLongTerm = async (payload: {
    category: LongTermMemoryCategory;
    subject: string;
    content: string;
    importance: number;
  }): Promise<boolean> => {
    setErrorMessage(null);
    try {
      const saved = await upsertLongTermMemoryLocal({
        profileKey,
        category: payload.category,
        subject: payload.subject,
        content: payload.content,
        importance: payload.importance,
        confidence: 1,
        source: 'manuel',
        syncStatus: 'pending',
      });
      if (supabaseReady) {
        await apiService.saveAdminLongTermMemory(saved).catch(() => {});
      }
      await syncLayeredMemoryWithSupabase(profileKey);
      await loadAll();
      return true;
    } catch (err: any) {
      setErrorMessage(err?.message || "Impossible d'ajouter ce souvenir.");
      return false;
    }
  };

  const handleSaveEditLongTerm = async (
    item: LongTermMemoryRecord,
    updates: {
      category: LongTermMemoryCategory;
      subject: string;
      content: string;
      importance: number;
    }
  ): Promise<boolean> => {
    setErrorMessage(null);
    try {
      const updated = await upsertLongTermMemoryLocal({
        id: item.id,
        profileKey: item.profileKey,
        category: updates.category,
        subject: updates.subject,
        content: updates.content,
        importance: updates.importance,
        confidence: item.confidence,
        source: item.source,
        pinned: item.pinned,
        syncStatus: 'pending',
      });
      if (supabaseReady) {
        await apiService.saveAdminLongTermMemory(updated).catch(() => {});
      }
      await syncLayeredMemoryWithSupabase(profileKey);
      await loadAll();
      return true;
    } catch (err: any) {
      setErrorMessage(err?.message || 'Impossible de modifier ce souvenir.');
      return false;
    }
  };

  const handleTogglePinLongTerm = async (item: LongTermMemoryRecord) => {
    const updated = await upsertLongTermMemoryLocal({
      id: item.id,
      profileKey: item.profileKey,
      category: item.category,
      subject: item.subject,
      content: item.content,
      importance: item.importance,
      confidence: item.confidence,
      source: item.source,
      pinned: !item.pinned,
      syncStatus: 'pending',
    });
    if (supabaseReady) {
      await apiService.saveAdminLongTermMemory(updated).catch(() => {});
    }
    await loadAll();
  };

  const handleDeleteLongTerm = async (id: string) => {
    await deleteLocalMemoryRecord('longTerm', id);
    if (supabaseReady) {
      await apiService.deleteAdminLongTermMemory(id).catch(() => {});
    }
    await loadAll();
  };

  const handleTogglePinEpisodic = async (ep: EpisodicMemoryRecord) => {
    const updated = await upsertEpisodicMemoryLocal({
      ...ep,
      pinned: !ep.pinned,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
    });
    if (supabaseReady) {
      await apiService.saveAdminEpisodicMemory(updated).catch(() => {});
    }
    await loadAll();
  };

  const handlePromoteEpisodic = async (ep: EpisodicMemoryRecord) => {
    const saved = await upsertLongTermMemoryLocal({
      profileKey: ep.profileKey,
      category: 'projet',
      subject: ep.threadTitle || ep.topics[0] || 'Souvenir promu',
      content: ep.outcome ? `${ep.summary} — Résultat : ${ep.outcome}` : ep.summary,
      importance: Math.max(4, ep.importance),
      confidence: 0.95,
      source: 'consolidation',
      sourceEpisodeId: ep.id,
      pinned: true,
      syncStatus: 'pending',
    });
    if (supabaseReady) {
      await apiService.saveAdminLongTermMemory(saved).catch(() => {});
    }
    setStatusMessage(`Épisode « ${ep.threadTitle || ep.id} » promu en mémoire long terme.`);
    await loadAll();
  };

  const handleDeleteEpisodic = async (id: string) => {
    await deleteLocalMemoryRecord('episodic', id);
    if (supabaseReady) {
      await apiService.deleteAdminEpisodicMemory(id).catch(() => {});
    }
    await loadAll();
  };

  const handleDeleteWorking = async (id: string) => {
    await deleteLocalMemoryRecord('working', id);
    if (supabaseReady) {
      await apiService.deleteAdminWorkingMemory(id).catch(() => {});
    }
    await loadAll();
  };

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
              <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Mémoire (3 Couches)</span>
            </h2>
            <p className="text-[11px] text-gray-400 truncate">
              Travail · Épisodique · Long terme — Local IndexedDB + Supabase
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {supabaseStatus && (
            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border ${
                supabaseReady
                  ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-950/50 border-amber-500/30 text-amber-300'
              }`}
            >
              <Database className="w-3 h-3" />
              {supabaseReady ? 'Supabase connecté' : 'Supabase à initialiser'}
            </span>
          )}

          <button
            type="button"
            disabled={isConsolidating}
            onClick={() => void handleConsolidate()}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-violet-950/50 hover:bg-violet-900/60 border border-violet-500/30 text-xs text-violet-200 transition disabled:opacity-50"
            title="Consolider les thèmes épisodiques récurrents vers le long terme"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isConsolidating ? 'animate-pulse' : ''}`} />
            <span>Consolider</span>
          </button>

          <button
            type="button"
            disabled={isSyncing}
            onClick={() => void handleSyncNow()}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-600/90 hover:bg-emerald-500 text-xs font-medium text-white transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>Synchroniser</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
        <div className="max-w-5xl mx-auto space-y-4">
          {statusMessage && (
            <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
              <span>{statusMessage}</span>
              <button type="button" onClick={() => setStatusMessage(null)} className="text-emerald-300 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                {errorMessage}
              </span>
              <button type="button" onClick={() => setErrorMessage(null)} className="text-red-300 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Setup Card when Supabase tables do not exist yet */}
          {supabaseStatus && !supabaseReady && setupSql && (
            <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/30 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5" />
                    Tables Supabase mémoire à créer (la mémoire locale fonctionne déjà)
                  </h3>
                  <p className="text-[11px] text-amber-200/80 mt-1">
                    {supabaseStatus.error || 'Exécute ce script dans Supabase → SQL Editor pour activer la synchronisation Web ↔ Android.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
                  className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] text-amber-200 transition"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedSql ? 'Copié' : 'Copier SQL'}
                </button>
              </div>
              <pre className="max-h-40 overflow-y-auto p-2.5 rounded-xl bg-[#05070B] border border-gray-800 text-[10px] text-gray-300 font-mono whitespace-pre-wrap">
                {setupSql}
              </pre>
            </div>
          )}

          {/* 3-Layer Overview Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setActiveLayer('working')}
              className={`p-3 rounded-2xl border text-left transition ${
                activeLayer === 'working'
                  ? 'bg-cyan-950/40 border-cyan-500/50 shadow-lg shadow-cyan-950/30'
                  : 'bg-[#090B10] border-gray-800 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" />
                  1. Mémoire de travail
                </span>
                <span className="text-xs font-mono font-bold text-white">{workingList.length}</span>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">Contexte actif des fils en cours</p>
            </button>

            <button
              type="button"
              onClick={() => setActiveLayer('episodic')}
              className={`p-3 rounded-2xl border text-left transition ${
                activeLayer === 'episodic'
                  ? 'bg-violet-950/40 border-violet-500/50 shadow-lg shadow-violet-950/30'
                  : 'bg-[#090B10] border-gray-800 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-violet-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  2. Mémoire épisodique
                </span>
                <span className="text-xs font-mono font-bold text-white">{episodicList.length}</span>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">Résumés datés & issues d’échanges</p>
            </button>

            <button
              type="button"
              onClick={() => setActiveLayer('long_term')}
              className={`p-3 rounded-2xl border text-left transition ${
                activeLayer === 'long_term'
                  ? 'bg-emerald-950/40 border-emerald-500/50 shadow-lg shadow-emerald-950/30'
                  : 'bg-[#090B10] border-gray-800 hover:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Brain className="w-3.5 h-3.5" />
                  3. Mémoire long terme
                </span>
                <span className="text-xs font-mono font-bold text-white">{longTermList.length}</span>
              </div>
              <p className="text-[11px] text-gray-400 mt-1">Profil, préférences, projets consolidés</p>
            </button>
          </div>

          {/* Search & Profile Bar */}
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Rechercher dans cette couche (MiniSearch)..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#090B10] border border-gray-800 text-xs text-gray-100 placeholder-gray-500 focus:outline-none focus:border-emerald-500/60"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={profileInput}
                onChange={e => setProfileInput(e.target.value)}
                placeholder="Profil sync (default)"
                className="w-32 px-2.5 py-2 rounded-xl bg-[#090B10] border border-gray-800 text-xs text-gray-200 focus:outline-none focus:border-emerald-500/60"
                title="Clé de profil partagée entre Web et Android"
              />
              <button
                type="button"
                onClick={handleApplyProfileKey}
                className="px-2.5 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 border border-gray-800 text-xs text-gray-200 transition"
              >
                Appliquer
              </button>

              {activeLayer === 'long_term' && (
                <button
                  type="button"
                  onClick={() => setIsAddOpen(v => !v)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs text-emerald-300 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter</span>
                </button>
              )}
            </div>
          </div>

          {activeLayer === 'working' && (
            <WorkingMemoryList
              items={filteredWorking}
              isLoading={isLoading}
              onDelete={handleDeleteWorking}
            />
          )}

          {activeLayer === 'episodic' && (
            <EpisodicMemoryList
              items={filteredEpisodic}
              isLoading={isLoading}
              onPromote={handlePromoteEpisodic}
              onTogglePin={handleTogglePinEpisodic}
              onDelete={handleDeleteEpisodic}
            />
          )}

          {activeLayer === 'long_term' && (
            <LongTermMemoryPanel
              items={filteredLongTerm}
              isLoading={isLoading}
              isAddOpen={isAddOpen}
              onCloseAdd={() => setIsAddOpen(false)}
              categoryFilter={categoryFilter}
              onChangeCategoryFilter={setCategoryFilter}
              onAdd={handleAddLongTerm}
              onSaveEdit={handleSaveEditLongTerm}
              onTogglePin={handleTogglePinLongTerm}
              onDelete={handleDeleteLongTerm}
            />
          )}
        </div>
      </div>
    </div>
  );
};
