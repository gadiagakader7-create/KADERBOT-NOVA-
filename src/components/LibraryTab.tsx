import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  Library,
  Pencil,
  Trash2,
  Check,
  X,
  Download,
  Upload,
  AlertCircle,
  CheckCircle2,
  Plus,
  Search,
} from 'lucide-react';
import { LibraryDoc } from '../types/kaderbot';
import {
  listDocs,
  getTotalSize,
  addDoc,
  extractFileForLibrary,
  renameDoc,
  deleteDoc,
  exportLibrary,
  importLibrary,
  MAX_LIBRARY_BYTES,
} from '../services/libraryService';
import {
  DOCUMENT_EXTENSIONS,
  isNativeFilePickerAvailable,
  LIBRARY_BACKUP_EXTENSIONS,
} from '../services/filePickerService';
import { DeviceFileBrowserModal } from './DeviceFileBrowserModal';
import { LocalLibraryProvider } from '../services/localProviders';

interface LibraryTabProps {
  activeDocIds: string[];
  onToggleDoc: (id: string) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
  onBack: () => void;
  onDocDeleted?: (id: string) => void;
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function formatDate(isoStr: string): string {
  try {
    return new Date(isoStr).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

const PAGE_SIZE = 25;

function isPackDoc(doc: LibraryDoc): boolean {
  return Boolean(doc.packId) || doc.type === 'encyclopedia';
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  activeDocIds,
  onToggleDoc,
  onBack,
  onDocDeleted,
}) => {
  const [docs, setDocs] = useState<LibraryDoc[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResultIds, setSearchResultIds] = useState<string[] | null>(null);
  const [docFilter, setDocFilter] = useState<'all' | 'personal' | 'packs'>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const searchProviderRef = useRef(new LocalLibraryProvider());

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [browserMode, setBrowserMode] = useState<'document' | 'backup' | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const addDocInputRef = useRef<HTMLInputElement>(null);
  const isNative = isNativeFilePickerAvailable();

  const loadLibrary = useCallback(async () => {
    setIsLoading(true);
    try {
      const [items, bytes] = await Promise.all([listDocs(), getTotalSize()]);
      setDocs(items);
      setTotalBytes(bytes);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Impossible de charger la bibliothèque.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleToggle = async (id: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const res = await onToggleDoc(id);
    if (!res.ok && res.error) {
      setErrorMsg(res.error);
    }
  };

  const handleSearch = useCallback(async (query: string) => {
    setSearchQuery(query);
    setVisibleLimit(PAGE_SIZE);
    if (!query.trim()) {
      setSearchResultIds(null);
      return;
    }
    const results = await searchProviderRef.current.search(query, { limit: 100 });
    setSearchResultIds(results.map(result => result.id));
  }, []);

  useEffect(() => {
    if (!searchQuery.trim()) return;
    let cancelled = false;
    searchProviderRef.current
      .search(searchQuery, { limit: 100 })
      .then(results => {
        if (!cancelled) {
          setSearchResultIds(results.map(result => result.id));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [docs, searchQuery]);

  const handleSaveRename = async (id: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await renameDoc(id, editingName);
      setEditingId(null);
      setEditingName('');
      await loadLibrary();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors du renommage.');
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await deleteDoc(id);
      setConfirmDeleteId(null);
      onDocDeleted?.(id);
      await loadLibrary();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erreur lors de la suppression.');
    }
  };

  const handleExport = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const json = await exportLibrary();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kaderbot-bibliotheque-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setStatusMsg('Bibliothèque exportée en JSON.');
    } catch (err: any) {
      setErrorMsg(err?.message || "Erreur lors de l'export.");
    }
  };

  const processImportedBackupFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const result = await importLibrary(text);
      await loadLibrary();
      setStatusMsg(
        `${result.imported} document(s) importé(s)${result.skipped > 0 ? `, ${result.skipped} ignoré(s)` : ''}.`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Erreur lors de l'import.");
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processImportedBackupFile(file);
  };

  const processAddedDocFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const extracted = await extractFileForLibrary(file);
      await addDoc({
        name: extracted.name,
        type: extracted.type,
        size: extracted.size,
        text: extracted.text,
      });
      await loadLibrary();
      setStatusMsg(`Document « ${extracted.name} » ajouté à la bibliothèque.`);
    } catch (err: any) {
      setErrorMsg(err?.message || "Erreur lors de l'ajout du document.");
    }
  };

  const handleAddDocInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processAddedDocFile(file);
  };

  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
  const maxMb = Math.round(MAX_LIBRARY_BYTES / (1024 * 1024));
  const usagePercent = Math.min(100, Math.round((totalBytes / MAX_LIBRARY_BYTES) * 100));
  const personalDocsCount = docs.filter(doc => !isPackDoc(doc)).length;
  const packDocsCount = docs.length - personalDocsCount;

  const baseVisibleDocs = searchResultIds
    ? searchResultIds
        .map(id => docs.find(doc => doc.id === id))
        .filter((doc): doc is LibraryDoc => Boolean(doc))
    : docs;

  const filteredDocs =
    packDocsCount === 0 || docFilter === 'all'
      ? baseVisibleDocs
      : docFilter === 'personal'
        ? baseVisibleDocs.filter(doc => !isPackDoc(doc))
        : baseVisibleDocs.filter(doc => isPackDoc(doc));

  const visibleDocs = filteredDocs.slice(0, visibleLimit);
  const hasMoreDocs = filteredDocs.length > visibleDocs.length;

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#050508] text-gray-100 max-w-5xl mx-auto w-full space-y-6">
      {/* Bouton retour Discussion */}
      <div className="flex items-center">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-gray-200 text-xs font-semibold transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4 text-emerald-400" />
          <span>Discussion</span>
        </button>
      </div>

      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-gray-800 pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <Library className="w-5 h-5 text-emerald-400" />
            <span>Bibliothèque</span>
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            Active jusqu’à 3 documents pour enrichir les réponses d’XHYBRIS Nova dans la discussion courante.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={addDocInputRef}
            type="file"
            accept={isNative ? '*/*' : '.txt,.md,.markdown,.pdf,.docx'}
            onChange={handleAddDocInput}
            className="hidden"
          />
          <input
            ref={importInputRef}
            type="file"
            accept={isNative ? '*/*' : '.json,application/json'}
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => {
              if (isNative) {
                setBrowserMode('document');
              } else {
                addDocInputRef.current?.click();
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-semibold text-emerald-300 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter un document</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={docs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] disabled:opacity-40 border border-gray-800 hover:border-emerald-500/40 text-xs font-semibold text-gray-200 transition"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Exporter la bibliothèque</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (isNative) {
                setBrowserMode('backup');
              } else {
                importInputRef.current?.click();
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-xs font-semibold text-gray-200 transition"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span>Importer une bibliothèque</span>
          </button>
        </div>
      </div>

      {/* Barre d'utilisation */}
      <div className="p-4 rounded-2xl bg-[#090B10] border border-gray-800 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-400">Espace utilisé</span>
          <span className="font-mono font-semibold text-emerald-300">
            {totalMb} Mo / {maxMb} Mo
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-gray-900 overflow-hidden border border-gray-800/80">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
            style={{ width: `${usagePercent}%` }}
          />
        </div>
      </div>

      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
          <input
            type="search"
            value={searchQuery}
            onChange={e => void handleSearch(e.target.value)}
            placeholder="Rechercher dans la Librairie avec MiniSearch..."
            className="w-full rounded-xl border border-gray-800 bg-[#090B10] py-2.5 pl-9 pr-3 text-sm text-white placeholder-gray-500 outline-none transition focus:border-emerald-500/50"
            aria-label="Rechercher dans la Librairie"
          />
        </div>

        {packDocsCount > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: `Tout (${docs.length.toLocaleString('fr-FR')})` },
                { id: 'personal', label: `Mes documents (${personalDocsCount.toLocaleString('fr-FR')})` },
                { id: 'packs', label: `Packs hors ligne (${packDocsCount.toLocaleString('fr-FR')})` },
              ] as const
            ).map(tab => {
              const active = docFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setDocFilter(tab.id);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                    active
                      ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                      : 'bg-[#090B10] border-gray-800 text-gray-400 hover:border-gray-700 hover:text-gray-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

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

      {/* Liste des documents */}
      {isLoading ? (
        <div className="py-12 text-center text-xs text-gray-400">Chargement de la bibliothèque...</div>
      ) : docs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs sm:text-sm text-gray-400">
          Aucun fichier. Utilise le 📎 dans la zone de saisie pour en ajouter.
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[#090B10] border border-gray-800/80 text-center text-xs sm:text-sm text-gray-400">
          {searchQuery.trim()
            ? 'Aucun résultat pour cette recherche.'
            : docFilter === 'personal'
              ? 'Aucun document personnel. Utilise « Ajouter un document » ou le 📎 dans le chat.'
              : 'Aucun document dans cette catégorie.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleDocs.map(doc => {
            const isActive = activeDocIds.includes(doc.id);
            const isEditing = editingId === doc.id;
            const isDeleting = confirmDeleteId === doc.id;

            return (
              <div
                key={doc.id}
                className={`p-3.5 sm:p-4 rounded-2xl border transition flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                  isActive
                    ? 'bg-emerald-950/20 border-emerald-500/40'
                    : 'bg-[#090B10] border-gray-800/90 hover:border-gray-700'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={editingName}
                        onChange={e => setEditingName(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') void handleSaveRename(doc.id);
                          if (e.key === 'Escape') {
                            setEditingId(null);
                            setEditingName('');
                          }
                        }}
                        autoFocus
                        className="flex-1 bg-[#161B26] border border-emerald-500/60 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRename(doc.id)}
                        className="p-1.5 rounded-lg bg-emerald-600/30 hover:bg-emerald-600/50 text-emerald-300 transition"
                        title="Valider"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditingName('');
                        }}
                        className="p-1.5 rounded-lg hover:bg-gray-800 text-gray-400 transition"
                        title="Annuler"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        {isActive && (
                          <span className="shrink-0 px-2 py-0.5 rounded-full bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold">
                            activé
                          </span>
                        )}
                        <h3 className="text-xs sm:text-sm font-bold text-white truncate">
                          {doc.name}
                        </h3>
                      </div>
                      <p className="text-[11px] text-gray-400 mt-1">
                        {doc.type.toUpperCase()}
                        {doc.source ? ` · ${doc.source}` : ''} · {formatFileSize(doc.size)} · {formatDate(doc.addedAt)}
                      </p>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggle(doc.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition active:scale-95 ${
                        isActive
                          ? 'bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/50 text-emerald-300'
                          : 'bg-[#121622] hover:bg-[#161c2c] border-gray-800 hover:border-emerald-500/40 text-gray-200'
                      }`}
                    >
                      {isActive ? 'Désactiver' : 'Activer'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setEditingId(doc.id);
                        setEditingName(doc.name);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#121622] hover:bg-gray-800 border border-gray-800 text-gray-300 hover:text-cyan-300 text-xs transition"
                      title="Renommer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Renommer</span>
                    </button>

                    {isDeleting ? (
                      <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-700/60 px-2 py-1 rounded-xl text-[11px] text-rose-200">
                        <span>Supprimer ?</span>
                        <button
                          type="button"
                          onClick={() => void handleConfirmDelete(doc.id)}
                          className="p-1 hover:bg-rose-600/50 rounded text-rose-100 font-bold transition"
                          title="Confirmer"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="p-1 hover:bg-gray-800 rounded text-gray-400 transition"
                          title="Annuler"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#121622] hover:bg-rose-950/50 border border-gray-800 hover:border-rose-500/40 text-gray-400 hover:text-rose-300 text-xs transition"
                        title="Supprimer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Supprimer</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {hasMoreDocs && (
            <div className="pt-2 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleLimit(prev => prev + PAGE_SIZE)}
                className="px-4 py-2 rounded-xl bg-[#121622] hover:bg-[#161c2c] border border-gray-800 hover:border-emerald-500/40 text-xs font-semibold text-gray-200 transition"
              >
                Afficher {Math.min(PAGE_SIZE, filteredDocs.length - visibleDocs.length)} de plus (
                {visibleDocs.length.toLocaleString('fr-FR')} / {filteredDocs.length.toLocaleString('fr-FR')})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mention en bas */}
      <p className="text-center text-[11px] text-gray-500 pt-2 pb-4">
        Les fichiers restent sur cet appareil et ce navigateur.
      </p>

      <DeviceFileBrowserModal
        isOpen={browserMode !== null}
        title={
          browserMode === 'backup'
            ? 'Importer une sauvegarde (.json)'
            : 'Ajouter un document Android'
        }
        allowedExtensions={browserMode === 'backup' ? LIBRARY_BACKUP_EXTENSIONS : DOCUMENT_EXTENSIONS}
        onClose={() => setBrowserMode(null)}
        onSelectFile={file =>
          browserMode === 'backup'
            ? processImportedBackupFile(file)
            : processAddedDocFile(file)
        }
        onFallbackSystemPicker={() => {
          if (browserMode === 'backup') {
            importInputRef.current?.click();
          } else {
            addDocInputRef.current?.click();
          }
        }}
      />
    </div>
  );
};
