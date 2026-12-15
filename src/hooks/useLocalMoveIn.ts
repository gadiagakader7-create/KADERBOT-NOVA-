import { useState, useEffect, useCallback, useRef } from 'react';
import {
  downloadAndInstallLibraryPack,
  fetchLibraryPackManifest,
  resolveLibraryPackArchiveUrl,
  type LocalResourceDownloadProgress,
} from '../services/localResourceDownloader';
import { getLocalResourceSnapshotWithStorage } from '../services/localResourceManager';
import type { LocalMoveInSummary } from '../components/LocalMoveIn';

const LOCAL_LIBRARY_MANIFEST_URL = String(
  import.meta.env.VITE_XHYBRIS_LIBRARY_MANIFEST_URL || '/local-packs/wikipedia-fr-pilot/manifest.json'
).trim();

export function useLocalMoveIn(isAdmin: boolean, activeTab: string) {
  const [isLocalMoveInPromptOpen, setIsLocalMoveInPromptOpen] = useState(false);
  const [isLocalMoveInInfoOpen, setIsLocalMoveInInfoOpen] = useState(false);
  const [localMoveInProgress, setLocalMoveInProgress] = useState<LocalResourceDownloadProgress | null>(null);
  const [localMoveInPackSummary, setLocalMoveInPackSummary] = useState<LocalMoveInSummary | null>(null);
  const installedResetTimerRef = useRef<number | null>(null);

  const clearInstalledResetTimer = useCallback(() => {
    if (installedResetTimerRef.current !== null) {
      window.clearTimeout(installedResetTimerRef.current);
      installedResetTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearInstalledResetTimer();
  }, [clearInstalledResetTimer]);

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
        if (!cancelled) {
          setLocalMoveInPackSummary({
            name: manifest.name,
            archiveBytes,
            documentCount: manifest.documentCount,
          });
          setIsLocalMoveInPromptOpen(true);
        }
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
    clearInstalledResetTimer();
    localStorage.setItem('xhybris_local_move_in_postponed_until', String(Date.now() + 24 * 60 * 60 * 1000));
    setIsLocalMoveInPromptOpen(false);
    setLocalMoveInProgress(null);
  }, [clearInstalledResetTimer]);

  const dismissLocalMoveIn = useCallback(() => {
    clearInstalledResetTimer();
    setIsLocalMoveInPromptOpen(false);
    setLocalMoveInProgress(null);
  }, [clearInstalledResetTimer]);

  const authorizeLocalMoveIn = useCallback(async () => {
    if (!LOCAL_LIBRARY_MANIFEST_URL) return;
    clearInstalledResetTimer();
    try {
      const manifest = await fetchLibraryPackManifest(LOCAL_LIBRARY_MANIFEST_URL);
      setLocalMoveInPackSummary({
        name: manifest.name,
        archiveBytes: manifest.sizes?.archiveBytes,
        documentCount: manifest.documentCount,
      });
      const archiveUrl = resolveLibraryPackArchiveUrl(LOCAL_LIBRARY_MANIFEST_URL, manifest);
      setLocalMoveInProgress({ state: 'checking', downloadedBytes: 0, message: 'Préparation de l’installation…' });
      await downloadAndInstallLibraryPack(
        { manifestUrl: LOCAL_LIBRARY_MANIFEST_URL, archiveUrl },
        setLocalMoveInProgress
      );
      installedResetTimerRef.current = window.setTimeout(() => {
        installedResetTimerRef.current = null;
        setLocalMoveInProgress(null);
        setIsLocalMoveInPromptOpen(false);
      }, 1600);
    } catch (error) {
      setLocalMoveInProgress({
        state: 'error',
        downloadedBytes: 0,
        message: error instanceof Error ? error.message : 'Installation impossible.',
      });
    }
  }, [clearInstalledResetTimer]);

  return {
    isLocalMoveInPromptOpen,
    setIsLocalMoveInPromptOpen,
    isLocalMoveInInfoOpen,
    setIsLocalMoveInInfoOpen,
    localMoveInProgress,
    localMoveInPackSummary,
    postponeLocalMoveIn,
    dismissLocalMoveIn,
    authorizeLocalMoveIn,
  };
}
