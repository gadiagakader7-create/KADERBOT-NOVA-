export type LocalResourceKind = 'synthesizer' | 'library' | 'user_data';

export type LocalResourceState =
  | 'not_installed'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'installed'
  | 'paused'
  | 'error';

export interface LocalResourceManifest {
  id: string;
  kind: LocalResourceKind;
  name: string;
  description: string;
  version: string;
  sizeBytes: number;
  url?: string;
  sha256?: string;
  required: boolean;
  order: number;
}

export interface LocalResourceRecord {
  id: string;
  state: LocalResourceState;
  version?: string;
  downloadedBytes: number;
  installedBytes: number;
  updatedAt: string;
  error?: string;
}

export interface LocalResourceSnapshot {
  manifests: LocalResourceManifest[];
  records: Record<string, LocalResourceRecord>;
  totalInstalledBytes: number;
  totalReservedBytes: number;
  storageFreeBytes?: number;
  storageQuotaBytes?: number;
}

export const LOCAL_RESOURCE_LIMITS: Record<LocalResourceKind, number> = {
  synthesizer: 500 * 1024 * 1024,
  library: 300 * 1024 * 1024,
  user_data: 200 * 1024 * 1024,
};

export const LOCAL_RESOURCE_TOTAL_LIMIT = 1024 * 1024 * 1024;
export const LOCAL_RESOURCE_TEMPORARY_MARGIN = 0.2;

export const DEFAULT_LOCAL_RESOURCE_MANIFEST: LocalResourceManifest[] = [
  {
    id: 'xhybris-synthesizer',
    kind: 'synthesizer',
    name: 'Synthétiseur local',
    description: 'Reformule les résultats locaux en langage naturel.',
    version: 'unavailable',
    sizeBytes: 0,
    required: false,
    order: 1,
  },
  {
    id: 'xhybris-library-base',
    kind: 'library',
    name: 'Librairie locale',
    description: 'Base de connaissances consultable hors ligne.',
    version: 'unavailable',
    sizeBytes: 0,
    required: false,
    order: 2,
  },
];
