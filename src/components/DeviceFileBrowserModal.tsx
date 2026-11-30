import React, { useCallback, useEffect, useState } from 'react';
import {
  Folder,
  FileText,
  ChevronLeft,
  HardDrive,
  Loader2,
  AlertCircle,
  X,
  FolderOpen,
  RefreshCw,
} from 'lucide-react';
import {
  ANDROID_STORAGE_ROOTS,
  DeviceFileEntry,
  DOCUMENT_EXTENSIONS,
  listDeviceFiles,
  readDeviceFileAsWebFile,
  StorageRootOption,
} from '../services/filePickerService';

interface DeviceFileBrowserModalProps {
  isOpen: boolean;
  title?: string;
  allowedExtensions?: Set<string>;
  onClose: () => void;
  onSelectFile: (file: File) => void | Promise<void>;
  onFallbackSystemPicker?: () => void;
}

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export const DeviceFileBrowserModal: React.FC<DeviceFileBrowserModalProps> = ({
  isOpen,
  title = 'Parcourir les fichiers Android',
  allowedExtensions = DOCUMENT_EXTENSIONS,
  onClose,
  onSelectFile,
  onFallbackSystemPicker,
}) => {
  const [selectedRoot, setSelectedRoot] = useState<StorageRootOption>(ANDROID_STORAGE_ROOTS[0]);
  const [currentPath, setCurrentPath] = useState<string>(ANDROID_STORAGE_ROOTS[0].initialPath);
  const [entries, setEntries] = useState<DeviceFileEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isReadingFile, setIsReadingFile] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDirectory = useCallback(
    async (root: StorageRootOption, path: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      const res = await listDeviceFiles(root.directory, path, allowedExtensions);
      setEntries(res.entries);
      if (res.error) {
        setErrorMsg(res.error);
      }
      setIsLoading(false);
    },
    [allowedExtensions]
  );

  useEffect(() => {
    if (!isOpen) return;
    void loadDirectory(selectedRoot, currentPath);
  }, [isOpen, selectedRoot, currentPath, loadDirectory]);

  if (!isOpen) return null;

  const handleSelectRoot = (root: StorageRootOption) => {
    setSelectedRoot(root);
    setCurrentPath(root.initialPath);
  };

  const handleGoUp = () => {
    if (!currentPath) return;
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    setCurrentPath(parts.join('/'));
  };

  const handleEntryClick = async (entry: DeviceFileEntry) => {
    if (entry.type === 'directory') {
      setCurrentPath(entry.path);
      return;
    }

    setErrorMsg(null);
    setIsReadingFile(entry.path);
    try {
      const file = await readDeviceFileAsWebFile(entry);
      await onSelectFile(file);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || `Impossible d'ouvrir « ${entry.name} ».`);
    } finally {
      setIsReadingFile(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center">
      <div
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />

      <div className="relative w-full max-w-xl max-h-[85dvh] flex flex-col bg-[#090B10] border border-gray-800 rounded-t-2xl sm:rounded-2xl shadow-2xl z-10 overflow-hidden pb-[env(safe-area-inset-bottom,0px)]">
        {/* En-tête */}
        <div className="px-4 py-3.5 border-b border-gray-800 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <HardDrive className="w-4 h-4 text-emerald-400 shrink-0" />
            <h3 className="text-sm font-bold text-white truncate">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition"
            title="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sélecteur de racine stockage */}
        <div className="px-4 py-2.5 border-b border-gray-800/80 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {ANDROID_STORAGE_ROOTS.map(root => {
            const active = root.id === selectedRoot.id;
            return (
              <button
                key={root.id}
                type="button"
                onClick={() => handleSelectRoot(root)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 border transition ${
                  active
                    ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#121622] border-gray-800 text-gray-300 hover:border-gray-700'
                }`}
              >
                {root.label}
              </button>
            );
          })}
        </div>

        {/* Fil d'Ariane + bouton retour dossier parent */}
        <div className="px-4 py-2 bg-[#0D111A] border-b border-gray-800/70 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {currentPath && (
              <button
                type="button"
                onClick={handleGoUp}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#161C2C] hover:bg-gray-800 text-xs text-gray-200 border border-gray-800 shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5 text-emerald-400" />
                <span>Parent</span>
              </button>
            )}
            <span className="text-[11px] font-mono text-gray-400 truncate">
              /{currentPath || selectedRoot.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadDirectory(selectedRoot, currentPath)}
            className="p-1.5 rounded-lg text-gray-400 hover:text-emerald-300 hover:bg-gray-800 transition shrink-0"
            title="Actualiser"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Liste des fichiers */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-h-[220px]">
          {isLoading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-gray-400">
              <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
              <span>Lecture du stockage...</span>
            </div>
          ) : errorMsg ? (
            <div className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-xs text-gray-400 space-y-1">
              <p>Aucun document compatible trouvé dans ce dossier.</p>
              <p className="text-[11px] text-gray-500">
                Formats supportés : {Array.from(allowedExtensions).join(', ')}
              </p>
            </div>
          ) : (
            entries.map(entry => {
              const isBusy = isReadingFile === entry.path;
              return (
                <button
                  key={entry.path}
                  type="button"
                  disabled={Boolean(isReadingFile)}
                  onClick={() => void handleEntryClick(entry)}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#121622] hover:bg-[#171D2D] border border-gray-800/90 hover:border-emerald-500/40 text-left transition active:scale-[0.99] disabled:opacity-60"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {entry.type === 'directory' ? (
                      <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : isBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-400 shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <span className="text-xs font-medium text-gray-100 truncate">
                      {entry.name}
                    </span>
                  </div>
                  <span className="text-[11px] text-gray-400 shrink-0 font-mono">
                    {entry.type === 'directory' ? 'Dossier' : formatSize(entry.size)}
                  </span>
                </button>
              );
            })
          )}
        </div>

        {/* Pied : fallback vers sélecteur système sans filtre bloquant */}
        {onFallbackSystemPicker && (
          <div className="px-4 py-3 border-t border-gray-800 bg-[#0D111A] shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onFallbackSystemPicker();
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-[#161C2C] hover:bg-[#1C2438] border border-gray-700/80 hover:border-emerald-500/40 text-xs font-semibold text-gray-200 transition"
            >
              <FolderOpen className="w-4 h-4 text-cyan-400" />
              <span>Ouvrir le sélecteur Android (tous fichiers)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
