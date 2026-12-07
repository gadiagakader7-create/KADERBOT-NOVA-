import {
  DEFAULT_LOCAL_RESOURCE_MANIFEST,
  LOCAL_RESOURCE_LIMITS,
  LOCAL_RESOURCE_TEMPORARY_MARGIN,
  LOCAL_RESOURCE_TOTAL_LIMIT,
  type LocalResourceKind,
  type LocalResourceManifest,
  type LocalResourceRecord,
  type LocalResourceSnapshot,
  type LocalResourceState,
} from '../types/localResources';

const STORAGE_KEY = 'xhybris_local_resources_v1';

type PersistedState = Pick<LocalResourceSnapshot, 'manifests' | 'records'>;

function now(): string {
  return new Date().toISOString();
}

function emptyRecord(id: string): LocalResourceRecord {
  return {
    id,
    state: 'not_installed',
    downloadedBytes: 0,
    installedBytes: 0,
    updatedAt: now(),
  };
}

function isResourceKind(value: unknown): value is LocalResourceKind {
  return value === 'synthesizer' || value === 'library' || value === 'user_data';
}

function sanitizeManifest(value: unknown): LocalResourceManifest[] {
  if (!Array.isArray(value)) return DEFAULT_LOCAL_RESOURCE_MANIFEST;

  const manifests = value.filter((item): item is LocalResourceManifest => {
    if (!item || typeof item !== 'object') return false;
    const candidate = item as Partial<LocalResourceManifest>;
    return (
      typeof candidate.id === 'string' &&
      typeof candidate.kind === 'string' &&
      isResourceKind(candidate.kind) &&
      typeof candidate.name === 'string' &&
      typeof candidate.description === 'string' &&
      typeof candidate.version === 'string' &&
      typeof candidate.sizeBytes === 'number' &&
      Number.isFinite(candidate.sizeBytes) &&
      Number.isInteger(candidate.sizeBytes) &&
      candidate.sizeBytes >= 0
    );
  });

  return manifests.length > 0 ? manifests : DEFAULT_LOCAL_RESOURCE_MANIFEST;
}

function sanitizeRecords(value: unknown): Record<string, LocalResourceRecord> {
  if (!value || typeof value !== 'object') return {};

  const records: Record<string, LocalResourceRecord> = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!raw || typeof raw !== 'object') continue;
    const candidate = raw as Partial<LocalResourceRecord>;
    const validStates: LocalResourceState[] = [
      'not_installed',
      'available',
      'downloading',
      'verifying',
      'installed',
      'paused',
      'error',
    ];
    if (
      typeof candidate.id !== 'string' ||
      typeof candidate.state !== 'string' ||
      !validStates.includes(candidate.state as LocalResourceState) ||
      typeof candidate.downloadedBytes !== 'number' ||
      typeof candidate.installedBytes !== 'number' ||
      typeof candidate.updatedAt !== 'string'
    ) {
      continue;
    }
    records[id] = {
      id: candidate.id,
      state: candidate.state as LocalResourceState,
      version: typeof candidate.version === 'string' ? candidate.version : undefined,
      downloadedBytes: Math.max(0, candidate.downloadedBytes),
      installedBytes: Math.max(0, candidate.installedBytes),
      updatedAt: candidate.updatedAt,
      error: typeof candidate.error === 'string' ? candidate.error : undefined,
    };
  }
  return records;
}

function readState(): PersistedState {
  if (typeof window === 'undefined') {
    return { manifests: DEFAULT_LOCAL_RESOURCE_MANIFEST, records: {} };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { manifests: DEFAULT_LOCAL_RESOURCE_MANIFEST, records: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      manifests: sanitizeManifest(parsed.manifests),
      records: sanitizeRecords(parsed.records),
    };
  } catch {
    return { manifests: DEFAULT_LOCAL_RESOURCE_MANIFEST, records: {} };
  }
}

function writeState(state: PersistedState): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function normalizeRecords(
  manifests: LocalResourceManifest[],
  records: Record<string, LocalResourceRecord>
): Record<string, LocalResourceRecord> {
  return Object.fromEntries(
    manifests.map(manifest => [manifest.id, records[manifest.id] || emptyRecord(manifest.id)])
  );
}

function calculateTotals(
  manifests: LocalResourceManifest[],
  records: Record<string, LocalResourceRecord>
): Pick<LocalResourceSnapshot, 'totalInstalledBytes' | 'totalReservedBytes'> {
  const totalInstalledBytes = manifests.reduce(
    (sum, manifest) => sum + Math.max(0, records[manifest.id]?.installedBytes || 0),
    0
  );
  const totalReservedBytes = manifests.reduce(
    (sum, manifest) => sum + (records[manifest.id]?.state === 'installed' ? 0 : manifest.sizeBytes),
    0
  );
  return { totalInstalledBytes, totalReservedBytes };
}

export function getLocalResourceSnapshot(): LocalResourceSnapshot {
  const state = readState();
  const records = normalizeRecords(state.manifests, state.records);
  const totals = calculateTotals(state.manifests, records);

  return {
    manifests: [...state.manifests].sort((a, b) => a.order - b.order),
    records,
    ...totals,
    storageFreeBytes: undefined,
    storageQuotaBytes: undefined,
  };
}

export async function getLocalResourceSnapshotWithStorage(): Promise<LocalResourceSnapshot> {
  const snapshot = getLocalResourceSnapshot();
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    const estimate = await navigator.storage.estimate();
    const quota = estimate.quota;
    const usage = estimate.usage;
    return {
      ...snapshot,
      storageQuotaBytes: quota,
      storageFreeBytes: quota !== undefined && usage !== undefined ? Math.max(0, quota - usage) : undefined,
    };
  }
  return snapshot;
}

export function saveLocalResourceManifest(manifests: LocalResourceManifest[]): LocalResourceSnapshot {
  const current = readState();
  const safeManifests = sanitizeManifest(manifests);
  const records = normalizeRecords(safeManifests, current.records);
  writeState({ manifests: safeManifests, records });
  return getLocalResourceSnapshot();
}

export function updateLocalResourceState(
  id: string,
  patch: Partial<Omit<LocalResourceRecord, 'id' | 'updatedAt'>>
): LocalResourceSnapshot {
  const current = readState();
  if (!current.manifests.some(manifest => manifest.id === id)) {
    throw new Error(`Ressource locale inconnue : ${id}`);
  }

  const previous = current.records[id] || emptyRecord(id);
  const next: LocalResourceRecord = {
    ...previous,
    ...patch,
    id,
    downloadedBytes: Math.max(0, patch.downloadedBytes ?? previous.downloadedBytes),
    installedBytes: Math.max(0, patch.installedBytes ?? previous.installedBytes),
    updatedAt: now(),
  };
  writeState({
    manifests: current.manifests,
    records: { ...current.records, [id]: next },
  });
  return getLocalResourceSnapshot();
}

export function getRequiredTemporaryBytes(manifest: LocalResourceManifest): number {
  return Math.ceil(manifest.sizeBytes * (1 + LOCAL_RESOURCE_TEMPORARY_MARGIN));
}

export function canInstallResource(
  manifest: LocalResourceManifest,
  snapshot = getLocalResourceSnapshot()
): { ok: boolean; reason?: string } {
  const sameKindBytes = snapshot.manifests.reduce((sum, item) => {
    if (item.kind !== manifest.kind || item.id === manifest.id) return sum;
    return sum + (snapshot.records[item.id]?.installedBytes || 0);
  }, 0);

  const kindLimit = LOCAL_RESOURCE_LIMITS[manifest.kind];
  if (sameKindBytes + manifest.sizeBytes > kindLimit) {
    return { ok: false, reason: `Le quota de la catégorie ${manifest.kind} serait dépassé.` };
  }

  const currentInstalled = snapshot.records[manifest.id]?.installedBytes || 0;
  const projectedTotal = snapshot.totalInstalledBytes - currentInstalled + manifest.sizeBytes;
  if (projectedTotal > LOCAL_RESOURCE_TOTAL_LIMIT) {
    return { ok: false, reason: 'Le plafond total de 1 Go serait dépassé.' };
  }

  const requiredTemporaryBytes = getRequiredTemporaryBytes(manifest);
  if (snapshot.storageFreeBytes !== undefined && snapshot.storageFreeBytes < requiredTemporaryBytes) {
    return { ok: false, reason: 'Espace libre insuffisant pour télécharger et valider cette ressource.' };
  }

  return { ok: true };
}

export function clearLocalResourceState(): void {
  if (typeof window !== 'undefined') window.localStorage.removeItem(STORAGE_KEY);
}

export const LOCAL_RESOURCE_STORAGE_KEY = STORAGE_KEY;
