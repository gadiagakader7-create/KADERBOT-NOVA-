import {
  canInstallResource,
  getLocalResourceSnapshot,
  getLocalResourceSnapshotWithStorage,
  saveLocalResourceManifest,
  updateLocalResourceState,
} from './localResourceManager';
import { importLibraryPack, type ImportLibraryPackResult, type LibraryPackManifest } from './localPackImporter';
import type { LocalResourceManifest, LocalResourceSnapshot } from '../types/localResources';

export interface RemoteLibraryPackManifest extends LibraryPackManifest {
  id?: string;
  description?: string;
  source?: string;
  sourceUrl?: string;
  files?: {
    archive?: string;
    documents?: string;
    licenses?: string;
  };
  sizes?: {
    archiveBytes?: number;
    documentsBytes?: number;
  };
  sha256?: {
    archive?: string;
    documents?: string;
  };
}

export interface LibraryPackDownloadDescriptor {
  manifestUrl: string;
  archiveUrl: string;
  /** Permet d’annuler proprement le téléchargement depuis l’interface. */
  signal?: AbortSignal;
}

export interface LocalResourceDownloadProgress {
  state: 'manifest' | 'checking' | 'downloading' | 'verifying' | 'importing' | 'installed' | 'error';
  downloadedBytes: number;
  totalBytes?: number;
  message?: string;
}

export interface LibraryPackDownloadResult {
  manifest: RemoteLibraryPackManifest;
  resource: LocalResourceManifest;
  importResult: ImportLibraryPackResult;
}

export function resolveLibraryPackArchiveUrl(
  manifestUrl: string,
  manifest: RemoteLibraryPackManifest
): string {
  const archivePath = manifest.files?.archive;
  if (!archivePath) throw new Error('Le manifeste ne fournit pas le nom de l’archive.');
  const baseUrl = new URL(
    manifestUrl,
    typeof globalThis.location?.origin === 'string' ? globalThis.location.origin : 'http://localhost'
  );
  return new URL(archivePath, baseUrl).toString();
}

function getManifestId(manifest: RemoteLibraryPackManifest): string {
  const id = manifest.packId || manifest.id;
  if (!id || !id.trim()) throw new Error('Le manifeste distant ne contient aucun identifiant de pack.');
  return id.trim();
}

function validateRemoteManifest(value: unknown): RemoteLibraryPackManifest {
  if (!value || typeof value !== 'object') throw new Error('Le manifeste distant est invalide.');
  const manifest = value as Partial<RemoteLibraryPackManifest>;
  const id = typeof manifest.packId === 'string' ? manifest.packId : manifest.id;
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    typeof manifest.version !== 'string' ||
    manifest.kind !== 'library' ||
    !Number.isInteger(manifest.documentCount) ||
    (manifest.documentCount as number) < 0
  ) {
    throw new Error('Le manifeste distant ne respecte pas le contrat de pack Librairie.');
  }

  const archiveBytes = manifest.sizes?.archiveBytes;
  const archiveHash = manifest.sha256?.archive;
  if (
    archiveBytes !== undefined && (!Number.isInteger(archiveBytes) || archiveBytes <= 0) ||
    archiveHash !== undefined && !/^[a-f0-9]{64}$/i.test(archiveHash)
  ) {
    throw new Error('La taille ou le SHA-256 de l’archive est invalide.');
  }
  return { ...manifest, packId: id.trim() } as RemoteLibraryPackManifest;
}

export async function fetchLibraryPackManifest(
  manifestUrl: string,
  signal?: AbortSignal
): Promise<RemoteLibraryPackManifest> {
  const response = await fetch(manifestUrl, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Impossible de récupérer le manifeste (${response.status}).`);
  return validateRemoteManifest(await response.json());
}

function toResourceManifest(manifest: RemoteLibraryPackManifest): LocalResourceManifest {
  const archiveBytes = manifest.sizes?.archiveBytes;
  if (!archiveBytes) {
    throw new Error('Le manifeste doit indiquer sizes.archiveBytes pour réserver l’espace.');
  }
  return {
    id: getManifestId(manifest),
    kind: 'library',
    name: manifest.name || `Librairie ${getManifestId(manifest)}`,
    description: manifest.description || `Pack documentaire ${manifest.language || ''}`.trim(),
    version: manifest.version,
    sizeBytes: archiveBytes,
    url: undefined,
    sha256: manifest.sha256?.archive,
    required: false,
    order: 2,
  };
}

function notify(
  callback: ((progress: LocalResourceDownloadProgress) => void) | undefined,
  progress: LocalResourceDownloadProgress
): void {
  callback?.(progress);
}

async function downloadArchive(
  archiveUrl: string,
  signal: AbortSignal | undefined,
  expectedBytes: number | undefined,
  onProgress: (downloadedBytes: number, totalBytes?: number) => void
): Promise<Uint8Array> {
  const response = await fetch(archiveUrl, { signal, headers: { Accept: 'application/gzip, application/zip' } });
  if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}).`);

  const contentLength = Number(response.headers.get('content-length')) || undefined;
  const totalBytes = expectedBytes || contentLength;
  if (expectedBytes && contentLength && contentLength !== expectedBytes) {
    throw new Error('La taille téléchargée ne correspond pas au manifeste.');
  }
  if (!response.body) {
    const fallback = new Uint8Array(await response.arrayBuffer());
    onProgress(fallback.byteLength, totalBytes);
    return fallback;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let downloadedBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (result.value) {
        chunks.push(result.value);
        downloadedBytes += result.value.byteLength;
        onProgress(downloadedBytes, totalBytes);
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (expectedBytes && downloadedBytes !== expectedBytes) {
    throw new Error('Le téléchargement est incomplet.');
  }
  const archive = new Uint8Array(downloadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    archive.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return archive;
}

/** Télécharge, vérifie puis installe un pack Librairie après appel explicite de l’interface. */
export async function downloadAndInstallLibraryPack(
  descriptor: LibraryPackDownloadDescriptor,
  onProgress?: (progress: LocalResourceDownloadProgress) => void
): Promise<LibraryPackDownloadResult> {
  notify(onProgress, { state: 'manifest', downloadedBytes: 0, message: 'Récupération du manifeste…' });
  const manifest = await fetchLibraryPackManifest(descriptor.manifestUrl, descriptor.signal);
  const resource = toResourceManifest(manifest);

  const current = getLocalResourceSnapshot();
  saveLocalResourceManifest([
    ...current.manifests.filter(item => item.id !== resource.id),
    resource,
  ]);

  notify(onProgress, { state: 'checking', downloadedBytes: 0, totalBytes: resource.sizeBytes, message: 'Vérification de l’espace disponible…' });
  const snapshot = await getLocalResourceSnapshotWithStorage();
  const capacity = canInstallResource(resource, snapshot);
  if (!capacity.ok) {
    updateLocalResourceState(resource.id, { state: 'error', version: resource.version, error: capacity.reason });
    throw new Error(capacity.reason);
  }

  updateLocalResourceState(resource.id, {
    state: 'downloading',
    version: resource.version,
    downloadedBytes: 0,
    installedBytes: 0,
    error: undefined,
  });

  try {
    let lastPersistedAt = 0;
    let lastPersistedBytes = 0;
    const archive = await downloadArchive(
      descriptor.archiveUrl,
      descriptor.signal,
      resource.sizeBytes,
      (downloadedBytes, totalBytes) => {
        const nowMs = Date.now();
        if (
          nowMs - lastPersistedAt >= 400 ||
          downloadedBytes - lastPersistedBytes >= 131072 ||
          (totalBytes !== undefined && downloadedBytes >= totalBytes)
        ) {
          lastPersistedAt = nowMs;
          lastPersistedBytes = downloadedBytes;
          updateLocalResourceState(resource.id, { state: 'downloading', downloadedBytes });
        }
        notify(onProgress, {
          state: 'downloading',
          downloadedBytes,
          totalBytes,
          message: 'Téléchargement du pack en cours…',
        });
      }
    );

    updateLocalResourceState(resource.id, { state: 'verifying', downloadedBytes: archive.byteLength });
    notify(onProgress, {
      state: 'verifying',
      downloadedBytes: archive.byteLength,
      totalBytes: resource.sizeBytes,
      message: 'Vérification SHA-256…',
    });

    updateLocalResourceState(resource.id, { state: 'verifying' });
    notify(onProgress, { state: 'importing', downloadedBytes: archive.byteLength, totalBytes: resource.sizeBytes, message: 'Import dans la Librairie…' });
    const importResult = await importLibraryPack(archive, { expectedSha256: resource.sha256 });

    updateLocalResourceState(resource.id, {
      state: 'installed',
      version: importResult.packVersion,
      downloadedBytes: archive.byteLength,
      installedBytes: importResult.bytes,
      error: undefined,
    });
    notify(onProgress, {
      state: 'installed',
      downloadedBytes: archive.byteLength,
      totalBytes: resource.sizeBytes,
      message: 'Pack installé avec succès.',
    });
    return { manifest, resource, importResult };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur d’installation du pack.';
    updateLocalResourceState(resource.id, { state: 'error', error: message });
    notify(onProgress, { state: 'error', downloadedBytes: 0, totalBytes: resource.sizeBytes, message });
    throw error;
  }
}
