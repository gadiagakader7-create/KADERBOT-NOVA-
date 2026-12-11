import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft,
  Fingerprint,
  History,
  ChevronDown,
  ChevronUp,
  Pencil,
  Check,
  X,
  Copy,
  RotateCcw,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Database,
  UploadCloud,
} from 'lucide-react';
import { apiService, IdentitySnapshotDto } from '../services/apiService';

interface IdentityTabProps {
  isAdmin: boolean;
  onBack: () => void;
  onIdentitySnapshotChange?: (snapshot: IdentitySnapshotDto) => void;
  onIdentityUpdated?: (previousSnapshot: IdentitySnapshotDto | null, nextSnapshot: IdentitySnapshotDto) => void;
}

export const IdentityTab: React.FC<IdentityTabProps> = ({
  isAdmin,
  onBack,
  onIdentitySnapshotChange,
  onIdentityUpdated,
}) => {
  const [snapshot, setSnapshot] = useState<IdentitySnapshotDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [expandedSections, setExpandedSections] = useState<Record<number, boolean>>({ 1: true });
  const [editingSectionNum, setEditingSectionNum] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);

  const applySnapshot = useCallback(
    (data: IdentitySnapshotDto, previous: IdentitySnapshotDto | null = null, isUpdate = false) => {
      setSnapshot(data);
      onIdentitySnapshotChange?.(data);
      if (isUpdate) {
        onIdentityUpdated?.(previous, data);
      }
    },
    [onIdentitySnapshotChange, onIdentityUpdated]
  );

  const loadIdentity = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiService.getAdminIdentity();
      applySnapshot(data);
    } catch (err: any) {
      setErrorMsg(err?.message || "Impossible de charger l'identité.");
    } finally {
      setIsLoading(false);
    }
  }, [isAdmin, applySnapshot]);

  useEffect(() => {
    void loadIdentity();
  }, [loadIdentity]);

  if (!isAdmin) {
    return null;
  }

  const toggleSection = (num: number) => {
    setExpandedSections(prev => ({ ...prev, [num]: !prev[num] }));
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1800);
    } catch {
      setErrorMsg('Impossible de copier dans le presse-papiers.');
    }
  };

  const startEditingSection = (num: number, currentContent: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setExpandedSections(prev => ({ ...prev, [num]: true }));
    setEditingSectionNum(num);
    setEditingDraft(currentContent);
  };

  const cancelEditing = () => {
    setEditingSectionNum(null);
    setEditingDraft('');
  };

  const buildUpdatedMarkdown = (baseSnapshot: IdentitySnapshotDto, num: number, trimmedDraft: string): string => {
    const updatedSections = baseSnapshot.sections.map(sec =>
      sec.number === num ? { ...sec, content: trimmedDraft } : sec
    );
    const preambleMatch = baseSnapshot.content.split(/\n##\s+1\./)[0]?.trim() || '# Identité Officielle — XHYBRIS Nova';
    return (
      `${preambleMatch}\n\n` +
      updatedSections
        .sort((a, b) => a.number - b.number)
        .map(sec => `${sec.fullHeading}\n${sec.content.trim()}`)
        .join('\n\n') +
      '\n'
    );
  };

  const saveDraftIfEditing = async (): Promise<IdentitySnapshotDto | null> => {
    if (!snapshot || editingSectionNum === null) return snapshot;
    const currentSection = snapshot.sections.find(s => s.number === editingSectionNum);
    const trimmedDraft = editingDraft.trim();
    if (!trimmedDraft) {
      throw new Error('Le contenu de la section ne peut pas être vide.');
    }
    if (trimmedDraft === (currentSection?.content.trim() || '')) {
      setEditingSectionNum(null);
      setEditingDraft('');
      return snapshot;
    }

    const nextMarkdown = buildUpdatedMarkdown(snapshot, editingSectionNum, trimmedDraft);
    if (nextMarkdown.length >= 20000) {
      throw new Error(`Taille maximale dépassée (${nextMarkdown.length} / 20 000 caractères max).`);
    }

    const prevSnapshot = snapshot;
    const updated = await apiService.saveAdminIdentity(nextMarkdown);
    applySnapshot(updated, prevSnapshot, true);
    setEditingSectionNum(null);
    setEditingDraft('');
    return updated;
  };

  const handleSaveSection = async (num: number) => {
    if (!snapshot) return;
    const trimmedDraft = editingDraft.trim();
    if (!trimmedDraft) {
      setErrorMsg('Le contenu de la section ne peut pas être vide.');
      return;
    }

    const nextMarkdown = buildUpdatedMarkdown(snapshot, num, trimmedDraft);
    if (nextMarkdown.length >= 20000) {
      setErrorMsg(`Taille maximale dépassée (${nextMarkdown.length} / 20 000 caractères max).`);
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const prevSnapshot = snapshot;
      const updated = await apiService.saveAdminIdentity(nextMarkdown);
      applySnapshot(updated, prevSnapshot, true);
      setEditingSectionNum(null);
      setEditingDraft('');
      setStatusMsg(
        `Section ${num} enregistrée et appliquée à XHYBRIS Nova.${
          updated.persistence.supabase.inSync
            ? ' Synchronisée automatiquement avec Supabase.'
            : ' Pense à cliquer sur « Synchroniser » pour la sauvegarder dans Supabase.'
        }`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Erreur lors de l'enregistrement.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncSupabase = async () => {
    if (!snapshot) return;
    setIsSyncing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (editingSectionNum !== null) {
        await saveDraftIfEditing();
      }
      const synced = await apiService.syncAdminIdentity();
      applySnapshot(synced);
      setStatusMsg('Identité synchronisée avec Supabase (public.app_identity) — persistante même après redéploiement Render.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de la synchronisation Supabase.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRestorePrevious = async () => {
    setIsRestoring(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmRestore(false);
    try {
      const prevSnapshot = snapshot;
      const restored = await apiService.restoreAdminIdentity();
      applySnapshot(restored, prevSnapshot, true);
      setEditingSectionNum(null);
      setEditingDraft('');
      setStatusMsg(
        `Version précédente restaurée et appliquée en mémoire.${
          restored.persistence.supabase.inSync
            ? ' Synchronisée avec Supabase.'
            : ' Pense à synchroniser avec Supabase si besoin.'
        }`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de la restauration.');
    } finally {
      setIsRestoring(false);
    }
  };

  const totalChars = snapshot?.content.length ?? 0;
  const journalEntries = (snapshot?.journal || '')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean);

  const editingSectionSavedContent =
    editingSectionNum !== null
      ? snapshot?.sections.find(s => s.number === editingSectionNum)?.content.trim() || ''
      : '';
  const hasUnsavedDraft =
    editingSectionNum !== null && editingDraft.trim() !== editingSectionSavedContent;
  const supabaseStatus = snapshot?.persistence.supabase;
  const supabaseInSync = Boolean(supabaseStatus?.inSync) && !hasUnsavedDraft;
  const showRedDot = Boolean(snapshot) && !supabaseInSync;

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#050508] text-gray-100 max-w-5xl mx-auto w-full space-y-5">
      {/* Bouton retour Discussion */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-gray-200 text-xs font-semibold transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4 text-emerald-400" />
          <span>Discussion</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadIdentity()}
            disabled={isLoading || isSyncing}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 text-xs font-medium text-gray-300 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            type="button"
            onClick={() => void handleSyncSupabase()}
            disabled={!snapshot || isSyncing || isSaving || isRestoring}
            className={`relative inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition active:scale-95 disabled:opacity-40 ${
              showRedDot
                ? 'bg-rose-600 hover:bg-rose-500 border border-rose-400/60 text-white shadow-[0_0_16px_rgba(244,63,94,0.35)]'
                : 'bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-200'
            }`}
          >
            {showRedDot && (
              <span
                className="w-2.5 h-2.5 rounded-full bg-white ring-2 ring-rose-300/80 animate-pulse shrink-0"
                title="Non synchronisé avec Supabase"
              />
            )}
            <UploadCloud className={`w-3.5 h-3.5 ${isSyncing ? 'animate-bounce' : ''}`} />
            <span>{isSyncing ? 'Synchronisation...' : 'Synchroniser'}</span>
          </button>

          <button
            type="button"
            onClick={() => snapshot && void handleCopyText('all', snapshot.content)}
            disabled={!snapshot}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] disabled:opacity-40 border border-gray-800 hover:border-emerald-500/40 text-xs font-semibold text-gray-200 transition"
          >
            {copiedKey === 'all' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Tout copié</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copier tout</span>
              </>
            )}
          </button>

          {confirmRestore ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-950/60 border border-amber-500/40 text-xs">
              <span className="text-amber-200 font-medium">Confirmer restauration ?</span>
              <button
                type="button"
                onClick={() => void handleRestorePrevious()}
                disabled={isRestoring}
                className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold"
              >
                Oui
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestore(false)}
                className="px-2 py-1 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300"
              >
                Non
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRestore(true)}
              disabled={!snapshot?.hasBackup || isRestoring}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-950/40 hover:bg-amber-900/50 disabled:opacity-40 border border-amber-600/40 text-xs font-semibold text-amber-200 transition"
            >
              <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              <span>{isRestoring ? 'Restauration...' : 'Restaurer la version précédente'}</span>
            </button>
          )}
        </div>
      </div>

      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-gray-800 pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2 flex-wrap">
            <Fingerprint className="w-5 h-5 text-emerald-400" />
            <span>Identité Officielle — XHYBRIS Nova</span>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-950/70 border border-amber-700/50 text-amber-300 inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              Admin
            </span>
            {showRedDot && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-rose-950/80 border border-rose-500/60 text-rose-200">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                <span>Non synchronisé Supabase</span>
              </span>
            )}
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            Source de vérité injectée automatiquement au serveur pour toutes les discussions et questions sur XHYBRIS Nova.
          </p>
        </div>
        <div className="text-xs font-mono px-3 py-1.5 rounded-xl bg-[#090B10] border border-gray-800 text-emerald-300 shrink-0">
          {totalChars} / 20 000 car.
        </div>
      </div>

      {/* Statut de synchronisation Supabase */}
      {snapshot && supabaseStatus && (
        <div
          className={`p-3.5 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            showRedDot
              ? 'bg-rose-950/25 border-rose-500/50'
              : 'bg-[#090B10] border-emerald-500/35'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 text-gray-200 min-w-0">
            <span
              className={`w-3 h-3 rounded-full shrink-0 mt-1 sm:mt-0 ${
                showRedDot
                  ? 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)] animate-pulse'
                  : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
              }`}
            />
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                <Database className={`w-3.5 h-3.5 shrink-0 ${showRedDot ? 'text-rose-400' : 'text-emerald-400'}`} />
                {hasUnsavedDraft ? (
                  <span className="text-rose-200">
                    Modification en cours non enregistrée et non synchronisée avec Supabase.
                  </span>
                ) : showRedDot ? (
                  <span className="text-rose-200">
                    Modification locale non synchronisée avec Supabase — clique sur « Synchroniser » pour la conserver durablement.
                  </span>
                ) : (
                  <span className="text-emerald-200">
                    Identité synchronisée avec Supabase (public.app_identity).
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-400">
                {supabaseStatus.configured
                  ? supabaseStatus.tableReady
                    ? `Table : public.app_identity (xhybris_nova)${
                        supabaseStatus.lastSyncedAt
                          ? ` · Dernière sync : ${new Date(supabaseStatus.lastSyncedAt).toLocaleString('fr-FR')}`
                          : ''
                      }`
                    : 'Table public.app_identity à créer dans Supabase (utilise « Copier SQL » ci-dessous).'
                  : 'Configuration serveur requise pour Supabase : SUPABASE_URL et SUPABASE_SECRET_KEY.'}
              </p>
              {supabaseStatus.error && showRedDot && (
                <p className="text-[11px] text-rose-300">
                  Dernier retour Supabase : {supabaseStatus.error}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSyncSupabase()}
              disabled={isSyncing || isSaving || isRestoring}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition disabled:opacity-40 ${
                showRedDot
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-700/60 text-emerald-200'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>{isSyncing ? 'Synchronisation...' : showRedDot ? 'Synchroniser' : 'Re-synchroniser'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Carte d'initialisation SQL Supabase si la table public.app_identity n'existe pas encore */}
      {snapshot && supabaseStatus && !supabaseStatus.tableReady && supabaseStatus.setupSql && (
        <div className="p-4 rounded-2xl bg-amber-950/20 border border-amber-500/30 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5" />
                Table public.app_identity à créer dans Supabase
              </h3>
              <p className="text-[11px] text-amber-200/80 mt-1">
                Exécute ce script une seule fois dans Supabase → SQL Editor, puis clique sur « Actualiser » ou « Synchroniser ».
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyText('setup_sql', supabaseStatus.setupSql)}
              className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] text-amber-200 transition"
            >
              {copiedKey === 'setup_sql' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'setup_sql' ? 'Copié' : 'Copier SQL'}</span>
            </button>
          </div>
          <pre className="max-h-44 overflow-y-auto p-2.5 rounded-xl bg-[#05070B] border border-gray-800 text-[10px] text-gray-300 font-mono whitespace-pre-wrap">
            {supabaseStatus.setupSql}
          </pre>
        </div>
      )}

      {/* Messages d'erreur / statut */}
      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {statusMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {isLoading ? (
        <div className="py-12 text-center text-xs text-gray-400">Chargement de la fiche d’identité...</div>
      ) : snapshot ? (
        <>
          {/* Section 8 — Journal d'évolution affiché en haut */}
          <div className="p-4 rounded-2xl bg-gradient-to-br from-[#0E131F] to-[#090B10] border border-cyan-500/30 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                <h3 className="text-xs sm:text-sm font-bold text-white">
                  Journal d’évolution (Section 8)
                </h3>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-800/40 text-cyan-300">
                Automatique
              </span>
            </div>
            {journalEntries.length === 0 ? (
              <p className="text-xs text-gray-500">Aucune entrée enregistrée.</p>
            ) : (
              <ul className="space-y-1 text-xs text-gray-300 max-h-40 overflow-y-auto pr-1">
                {journalEntries.map((line, idx) => (
                  <li key={idx} className="leading-relaxed font-mono text-[11px] text-cyan-100/90">
                    {line}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* 10 sections repliables / dépliables */}
          <div className="space-y-2.5 pb-6">
            {snapshot.sections.map(sec => {
              const isExpanded = Boolean(expandedSections[sec.number]);
              const isEditing = editingSectionNum === sec.number;
              const isJournal = sec.number === 8;

              return (
                <div
                  key={sec.number}
                  className="rounded-2xl bg-[#090B10] border border-gray-800/90 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#0D1119]/70">
                    <button
                      type="button"
                      onClick={() => toggleSection(sec.number)}
                      className="flex-1 flex items-center gap-2 text-left min-w-0"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />
                      )}
                      <span className="text-xs sm:text-sm font-bold text-white truncate">
                        {sec.number}. {sec.title}
                      </span>
                      {isEditing && editingDraft.trim() !== sec.content.trim() && (
                        <span
                          className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0"
                          title="Modification non enregistrée et non synchronisée avec Supabase"
                        />
                      )}
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyText(`sec_${sec.number}`, `${sec.fullHeading}\n${sec.content}`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#121622] hover:bg-gray-800 border border-gray-800 text-[11px] text-gray-300 transition"
                      >
                        {copiedKey === `sec_${sec.number}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Copy className="w-3 h-3 text-gray-400" />
                        )}
                        <span>{copiedKey === `sec_${sec.number}` ? 'Copié' : 'Copier'}</span>
                      </button>

                      {!isJournal && !isEditing && (
                        <button
                          type="button"
                          onClick={() => startEditingSection(sec.number, sec.content)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 transition"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Modifier</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-4 border-t border-gray-800/80">
                      {isEditing ? (
                        <div className="space-y-3">
                          <textarea
                            rows={6}
                            value={editingDraft}
                            onChange={e => setEditingDraft(e.target.value)}
                            className="w-full bg-[#050508] border border-emerald-500/40 rounded-xl p-3 text-xs text-gray-100 font-mono leading-relaxed focus:outline-none focus:border-emerald-400"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={cancelEditing}
                              disabled={isSaving || isSyncing}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-xs text-gray-200 transition"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>Annuler</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSaveSection(sec.number)}
                              disabled={isSaving || isSyncing}
                              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-bold text-white transition"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{isSaving ? 'Enregistrement...' : 'Enregistrer'}</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <pre className="whitespace-pre-wrap break-words font-sans text-xs text-gray-300 leading-relaxed">
                          {sec.content}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
};
