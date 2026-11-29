import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';

export const DEFAULT_RENDER_API_URL = 'https://kaderbot-nova.onrender.com';

export interface MobileUpdateManifest {
  url: string;
  version: string;
  checksum: string;
  channel?: string;
}

export function getMobileApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE_URL
      ? String(import.meta.env.VITE_API_BASE_URL).trim().replace(/\/+$/, '')
      : '';

  if (configured) return configured;

  if (typeof window !== 'undefined' && !Capacitor.isNativePlatform()) {
    return window.location.origin;
  }

  return DEFAULT_RENDER_API_URL;
}

function isPlaceholderUrl(url: string): boolean {
  return !url || url.includes('[MON-URL-RENDER]');
}

function resolveBundleUrl(rawUrl: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  const cleanPath = rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  return `${baseUrl}${cleanPath}`;
}

export async function getCurrentBundleVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    return 'web';
  }
  try {
    const info = await CapacitorUpdater.current();
    return info.bundle?.version || info.native || 'builtin';
  } catch (err) {
    console.warn('[OTA] Impossible de lire la version courante :', err);
    return 'unknown';
  }
}

/**
 * À appeler dès le montage de l'application sur mobile pour valider le bundle actif
 * (empêche le rollback automatique) puis vérifier silencieusement les mises à jour OTA.
 */
export async function initOtaOnStartup(channel = 'production'): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  try {
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    console.warn('[OTA] notifyAppReady a échoué :', err);
  }

  await checkOtaUpdate(channel);
}

/**
 * Vérifie si un nouveau bundle OTA est disponible sur le serveur Render.
 * Utilise CapacitorUpdater.next() (activation au prochain passage en arrière-plan / redémarrage)
 * afin de ne jamais couper une conversation en cours.
 */
export async function checkOtaUpdate(
  channel = 'production'
): Promise<{ updated: boolean; version?: string }> {
  if (!Capacitor.isNativePlatform()) {
    return { updated: false };
  }

  const baseUrl = getMobileApiBaseUrl();
  if (isPlaceholderUrl(baseUrl)) {
    console.warn('[OTA] VITE_API_BASE_URL non configuré : vérification OTA ignorée.');
    return { updated: false };
  }

  try {
    const response = await fetch(
      `${baseUrl}/api/mobile/update?channel=${encodeURIComponent(channel)}`,
      { method: 'GET', cache: 'no-store' }
    );

    if (response.status === 404) {
      return { updated: false };
    }
    if (!response.ok) {
      console.warn(`[OTA] Réponse serveur inattendue (${response.status}).`);
      return { updated: false };
    }

    const manifest = (await response.json()) as Partial<MobileUpdateManifest>;
    if (!manifest?.url || !manifest?.version || !manifest?.checksum) {
      console.warn('[OTA] Manifeste de mise à jour incomplet.');
      return { updated: false };
    }

    const current = await CapacitorUpdater.current();
    const currentVersion = current.bundle?.version || 'builtin';
    if (currentVersion === manifest.version) {
      return { updated: false, version: currentVersion };
    }

    // Évite de retélécharger un bundle déjà présent localement (sauf s'il avait échoué)
    const localBundles = await CapacitorUpdater.list().catch(() => ({ bundles: [] }));
    const existing = localBundles.bundles.find(
      b => b.version === manifest.version && b.status !== 'error'
    );
    if (existing) {
      await CapacitorUpdater.next({ id: existing.id });
      return { updated: true, version: manifest.version };
    }

    const zipUrl = resolveBundleUrl(manifest.url, baseUrl);
    const downloaded = await CapacitorUpdater.download({
      url: zipUrl,
      version: manifest.version,
      checksum: manifest.checksum,
    });

    if (
      manifest.checksum &&
      downloaded.checksum &&
      downloaded.checksum.toLowerCase() !== manifest.checksum.toLowerCase()
    ) {
      await CapacitorUpdater.delete({ id: downloaded.id }).catch(() => {});
      throw new Error('Somme de contrôle SHA-256 invalide pour le bundle téléchargé.');
    }

    // Planifie l'activation au prochain redémarrage/arrière-plan (aucune coupure en direct)
    await CapacitorUpdater.next({ id: downloaded.id });
    return { updated: true, version: downloaded.version };
  } catch (err) {
    console.warn('[OTA] Échec silencieux de la vérification OTA :', err);
    return { updated: false };
  }
}
