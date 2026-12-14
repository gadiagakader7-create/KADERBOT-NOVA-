import { useState, useEffect, useCallback } from 'react';
import {
  downloadAndInstallLibraryPack,
  fetchLibraryPackManifest,
  resolveLibraryPackArchiveUrl,
  type LocalResourceDownloadProgress,
} from '../services/localResourceDownloader';
import { getLocalResourceSnapshotWithStorage } from '../services/localResourceManager';
import { resolveApiUrl } from '../services/api/apiClient';

const LOCAL_LIBRARY_MANIFEST_PATH = String(
  import.meta.env.VITE_XHYBRIS_LIBRARY_MANIFEST_URL || '/local-packs/wikipedia-fr-pilot/manifest.json'
).trim();
const LOCAL_LIBRARY_MANIFEST_URL = resolveApiUrl(LOCAL_LIBRARY_MANIFEST_PATH);

export function useLocalMoveIn(isAdmin: boolean, activeTab: string) {
  const [isLocalMoveInPromptOpen, setIsLocalMoveInPromptOpen] = useState(false);
  const [isLocalMoveInInfoOpen, setIsLocalMoveInInfoOpen] = useState(false);
  const [localMoveInProgress, setLocalMoveInProgress] = useState<LocalResourceDownloadProgress | null>(null);

  useEffect(() => {
    if (isAdmin || activeTab !== 'chat' || !LOCAL_LIBRARY_MANIFEST_URL || isLocalMoveInInfoOpen) return;
    const postponedUntil = Number(localStorage.getItem('xhybris_local_move_in_postponed_until') || 0);
    if (postponedUntil > Date.now()) return;
    let cancelled = false;

    const checkReadiness = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const manifest = await fetchLibraryPackManifest(LOCAL_LIBRARY_MANIFEST_URL);
        const resourceId = manifest.packId || manifest.id;
        const snapshot = await getLocalResourceSnapshotWithStorage();
        const record = resourceId ? snapshot.records[resourceId] : undefined;
        if (record?.state === 'installed' && record.version === manifest.version) return;
        const archiveBytes = manifest.sizes?.archiveBytes || 0;
        const requiredBytes = Math.ceil(archiveBytes * 1.2);
        if (snapshot.storageFreeBytes !== undefined && requiredBytes > snapshot.storageFreeBytes) return;
        if (!cancelled) setIsLocalMoveInPromptOpen(true);
      } catch {
        // Une nouvelle vérification aura lieu au prochain retour en ligne.
      }
    };

    const timer = window.setTimeout(() => void checkReadiness(), 1800);
    window.addEventListener('online', checkReadiness);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', checkReadiness);
    };
  }, [activeTab, isAdmin, isLocalMoveInInfoOpen]);

  const postponeLocalMoveIn = useCallback(() => {
    localStorage.setItem('xhybris_local_move_in_postponed_until', String(Date.now() + 24 * 60 * 60 * 1000));
    setIsLocalMoveInPromptOpen(false);
  }, []);

  const authorizeLocalMoveIn = useCallback(async () => {
    if (!LOCAL_LIBRARY_MANIFEST_URL) return;
    setLocalMoveInProgress({ state: 'manifest', downloadedBytes: 0, message: 'Récupération du manifeste…' });
    try {
      const manifest = await fetchLibraryPackManifest(LOCAL_LIBRARY_MANIFEST_URL);
      const archiveUrl = resolveLibraryPackArchiveUrl(LOCAL_LIBRARY_MANIFEST_URL, manifest);
      setLocalMoveInProgress({ state: 'checking', downloadedBytes: 0, message: 'Préparation de l’installation…' });
      await downloadAndInstallLibraryPack(
        { manifestUrl: LOCAL_LIBRARY_MANIFEST_URL, archiveUrl },
        setLocalMoveInProgress
      );
    } catch (error) {
      setLocalMoveInProgress({
        state: 'error',
        downloadedBytes: 0,
        message: error instanceof Error ? error.message : 'Installation impossible.',
      });
    }
  }, []);

  return {
    isLocalMoveInPromptOpen,
    setIsLocalMoveInPromptOpen,
    isLocalMoveInInfoOpen,
    setIsLocalMoveInInfoOpen,
    localMoveInProgress,
    postponeLocalMoveIn,
    authorizeLocalMoveIn,
  };
}
