import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Brain,
  Check,
  Clock,
  Copy,
  Database,
  Layers,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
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

interface MemoryTabProps {
  isAdmin: boolean;
  onBack: () => void;
}

const CATEGORY_LABELS: Record<LongTermMemoryCategory, string> = {
  profil: 'Profil',
  preference: 'Préférence',
  projet: 'Projet',
  connaissance: 'Connaissance',
  regle: 'Règle',
  relation: 'Relation',
};

const CATEGORY_STYLES: Record<LongTermMemoryCategory, string> = {
  profil: 'bg-emerald-950/60 border-emerald-500/30 text-emerald-300',
  preference: 'bg-cyan-950/60 border-cyan-500/30 text-cyan-300',
  projet: 'bg-violet-950/60 border-violet-500/30 text-violet-300',
  connaissance: 'bg-sky-950/60 border-sky-500/30 text-sky-300',
  regle: 'bg-amber-950/60 border-amber-500/30 text-amber-300',
  relation: 'bg-pink-950/60 border-pink-500/30 text-pink-300',
};

function mergeLayerItems<T extends { id: string; updatedAt: string }>(
  localItems: T[],
  remoteItems: T[]
): T[] {
  const map = new Map<string, T>();
  for (const r of remoteItems) map.set(r.id, r);
  for (const l of localItems) {
    const r = map.get(l.id);
    if (!r) {
      map.set(l.id, l);
      continue;
    }
    if (Date.parse(l.updatedAt || '') > Date.parse(r.updatedAt || '')) {
      map.set(l.id, l);
    }
  }
  return Array.from(map.values());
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
  const [newCategory, setNewCategory] = useState<LongTermMemoryCategory>('profil');
  const [newSubject, setNewSubject] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newImportance, setNewImportance] = useState(4);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<LongTermMemoryCategory>('connaissance');
  const [editImportance, setEditImportance] = useState(3);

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

  const handleAddLongTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubject.trim() || !newContent.trim()) return;
    setErrorMessage(null);
    try {
      const saved = await upsertLongTermMemoryLocal({
        profileKey,
        category: newCategory,
        subject: newSubject.trim(),
        content: newContent.trim(),
        importance: newImportance,
        confidence: 1,
        source: 'manuel',
        syncStatus: 'pending',
      });
      if (supabaseReady) {
        await apiService.saveAdminLongTermMemory(saved).catch(() => {});
      }
      setNewSubject('');
      setNewContent('');
      setNewImportance(4);
      setIsAddOpen(false);
      await syncLayeredMemoryWithSupabase(profileKey);
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || "Impossible d'ajouter ce souvenir.");
    }
  };

  const handleSaveEditLongTerm = async (item: LongTermMemoryRecord) => {
    if (!editSubject.trim() || !editContent.trim()) return;
    setErrorMessage(null);
    try {
      const updated = await upsertLongTermMemoryLocal({
        id: item.id,
        profileKey: item.profileKey,
        category: editCategory,
        subject: editSubject.trim(),
        content: editContent.trim(),
        importance: editImportance,
        confidence: item.confidence,
        source: item.source,
        pinned: item.pinned,
        syncStatus: 'pending',
      });
      if (supabaseReady) {
        await apiService.saveAdminLongTermMemory(updated).catch(() => {});
      }
      setEditingId(null);
      await syncLayeredMemoryWithSupabase(profileKey);
      await loadAll();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Impossible de modifier ce souvenir.');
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

          {/* Add Long-Term Memory Form */}
          {activeLayer === 'long_term' && isAddOpen && (
            <form
              onSubmit={handleAddLongTerm}
              className="p-4 rounded-2xl bg-[#090B10] border border-emerald-500/30 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value as LongTermMemoryCategory)}
                  className="px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newSubject}
                  onChange={e => setNewSubject(e.target.value)}
                  placeholder="Sujet (ex: Base de données)"
                  required
                  className="px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
                />
                <select
                  value={newImportance}
                  onChange={e => setNewImportance(Number(e.target.value))}
                  className="px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
                >
                  {[5, 4, 3, 2, 1].map(lvl => (
                    <option key={lvl} value={lvl}>
                      Importance {lvl}/5
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                value={newContent}
                onChange={e => setNewContent(e.target.value)}
                placeholder="Fait durable à retenir sur le long terme..."
                rows={2}
                required
                className="w-full px-3 py-2 rounded-xl bg-[#050508] border border-gray-800 text-xs text-gray-100"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="px-3 py-1.5 rounded-xl bg-gray-900 border border-gray-800 text-xs text-gray-300"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
                >
                  <Save className="w-3.5 h-3.5" />
                  Enregistrer
                </button>
              </div>
            </form>
          )}

          {/* Category filter for Long Term */}
          {activeLayer === 'long_term' && (
            <div className="flex flex-wrap gap-1.5">
              {(['all', 'profil', 'preference', 'projet', 'connaissance', 'regle', 'relation'] as const).map(
                cat => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
                      categoryFilter === cat
                        ? 'bg-emerald-600/25 border-emerald-500/50 text-emerald-200'
                        : 'bg-[#090B10] border-gray-800 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {cat === 'all' ? 'Toutes catégories' : CATEGORY_LABELS[cat]}
                  </button>
                )
              )}
            </div>
          )}

          {/* LAYER 1: WORKING MEMORY */}
          {activeLayer === 'working' && (
            <div className="space-y-2.5">
              {isLoading && filteredWorking.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">Chargement…</div>
              ) : filteredWorking.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
                  Aucune mémoire de travail active. Elle se remplit automatiquement dès qu’une discussion démarre.
                </div>
              ) : (
                filteredWorking.map(item => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-cyan-300">
                          {item.activeGoal || '(Objectif en attente)'}
                        </div>
                        <div className="text-[10px] text-gray-500 mt-0.5">
                          Fil : {item.threadId} · {item.recentTurnsCount} message(s) · {formatDate(item.updatedAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDeleteWorking(item.id)}
                        className="p-1.5 rounded-lg bg-gray-900 hover:bg-red-950/60 border border-gray-800 text-gray-400 hover:text-red-300 transition"
                        title="Effacer cette mémoire de travail"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {item.activeEntities.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.activeEntities.map(ent => (
                          <span
                            key={ent}
                            className="px-2 py-0.5 rounded-md bg-cyan-950/40 border border-cyan-500/20 text-[10px] text-cyan-200"
                          >
                            {ent}
                          </span>
                        ))}
                      </div>
                    )}
                    {item.scratchpad.length > 0 && (
                      <ul className="text-[11px] text-gray-300 space-y-0.5 list-disc list-inside">
                        {item.scratchpad.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* LAYER 2: EPISODIC MEMORY */}
          {activeLayer === 'episodic' && (
            <div className="space-y-2.5">
              {isLoading && filteredEpisodic.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">Chargement…</div>
              ) : filteredEpisodic.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
                  Aucun épisode enregistré. Chaque échange substantiel génère un souvenir daté.
                </div>
              ) : (
                filteredEpisodic.map(ep => (
                  <div
                    key={ep.id}
                    className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-violet-300 truncate">
                            {ep.threadTitle || 'Épisode de discussion'}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-gray-900 border border-gray-800 text-gray-400">
                            Imp. {ep.importance}/5
                          </span>
                          {ep.syncStatus && (
                            <span className="text-[10px] text-gray-500">{ep.syncStatus}</span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-500 mt-0.5">
                          {formatDate(ep.occurredAt)} · {ep.messageCount} message(s)
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handlePromoteEpisodic(ep)}
                          className="p-1.5 rounded-lg bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-500/30 text-emerald-300 transition"
                          title="Promouvoir vers la mémoire long terme"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTogglePinEpisodic(ep)}
                          className={`p-1.5 rounded-lg border transition ${
                            ep.pinned
                              ? 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                              : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                          }`}
                          title={ep.pinned ? 'Désépingler' : 'Épingler'}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteEpisodic(ep.id)}
                          className="p-1.5 rounded-lg bg-gray-900 hover:bg-red-950/60 border border-gray-800 text-gray-400 hover:text-red-300 transition"
                          title="Supprimer cet épisode"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-gray-200 leading-relaxed">{ep.summary}</p>
                    {ep.outcome && (
                      <p className="text-[11px] text-emerald-300/90">
                        Résultat : {ep.outcome}
                      </p>
                    )}
                    {ep.topics.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {ep.topics.map(topic => (
                          <span
                            key={topic}
                            className="px-2 py-0.5 rounded-md bg-violet-950/40 border border-violet-500/20 text-[10px] text-violet-200"
                          >
                            #{topic}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* LAYER 3: LONG-TERM MEMORY */}
          {activeLayer === 'long_term' && (
            <div className="space-y-2.5">
              {isLoading && filteredLongTerm.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-500">Chargement…</div>
              ) : filteredLongTerm.length === 0 ? (
                <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs text-gray-400">
                  Aucun souvenir long terme pour ce filtre. XHYBRIS Nova apprend automatiquement au fil des échanges ou via le bouton « Ajouter ».
                </div>
              ) : (
                filteredLongTerm.map(item => {
                  const isEditing = editingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-2xl bg-[#090B10] border border-gray-800/90 space-y-2"
                    >
                      {isEditing ? (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select
                              value={editCategory}
                              onChange={e => setEditCategory(e.target.value as LongTermMemoryCategory)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                            >
                              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                                <option key={k} value={k}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={editSubject}
                              onChange={e => setEditSubject(e.target.value)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                            />
                            <select
                              value={editImportance}
                              onChange={e => setEditImportance(Number(e.target.value))}
                              className="px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                            >
                              {[5, 4, 3, 2, 1].map(lvl => (
                                <option key={lvl} value={lvl}>
                                  Importance {lvl}/5
                                </option>
                              ))}
                            </select>
                          </div>
                          <textarea
                            value={editContent}
                            onChange={e => setEditContent(e.target.value)}
                            rows={2}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-[#050508] border border-gray-800 text-xs text-gray-100"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 rounded-lg bg-gray-900 text-xs text-gray-300"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveEditLongTerm(item)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-xs text-white"
                            >
                              Sauvegarder
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[10px] border ${
                                    CATEGORY_STYLES[item.category] || CATEGORY_STYLES.connaissance
                                  }`}
                                >
                                  {CATEGORY_LABELS[item.category] || item.category}
                                </span>
                                <span className="text-xs font-bold text-white">{item.subject}</span>
                                <span className="text-[10px] text-gray-400">
                                  Imp. {item.importance}/5 · {item.reinforcements}×
                                </span>
                                <span className="text-[10px] text-gray-500">
                                  {item.source} · {item.syncStatus || 'synced'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleTogglePinLongTerm(item)}
                                className={`p-1.5 rounded-lg border transition ${
                                  item.pinned
                                    ? 'bg-amber-950/50 border-amber-500/40 text-amber-300'
                                    : 'bg-gray-900 border-gray-800 text-gray-400 hover:text-white'
                                }`}
                                title={item.pinned ? 'Désépingler' : 'Épingler'}
                              >
                                <Pin className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(item.id);
                                  setEditSubject(item.subject);
                                  setEditContent(item.content);
                                  setEditCategory(item.category);
                                  setEditImportance(item.importance);
                                }}
                                className="p-1.5 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-800 text-gray-400 hover:text-white transition"
                                title="Modifier"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteLongTerm(item.id)}
                                className="p-1.5 rounded-lg bg-gray-900 hover:bg-red-950/60 border border-gray-800 text-gray-400 hover:text-red-300 transition"
                                title="Supprimer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <p className="text-xs text-gray-200 leading-relaxed">{item.content}</p>
                          <div className="text-[10px] text-gray-500">
                            Mis à jour : {formatDate(item.updatedAt)} · Confiance : {Math.round(item.confidence * 100)}%
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
