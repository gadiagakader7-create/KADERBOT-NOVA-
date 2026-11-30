import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem, FileInfo } from '@capacitor/filesystem';

export const DOCUMENT_EXTENSIONS = new Set(['.txt', '.md', '.markdown', '.pdf', '.docx']);
export const LIBRARY_BACKUP_EXTENSIONS = new Set(['.json']);

export interface StorageRootOption {
  id: string;
  label: string;
  directory: Directory;
  initialPath: string;
}

export const ANDROID_STORAGE_ROOTS: StorageRootOption[] = [
  { id: 'downloads', label: 'Téléchargements', directory: Directory.ExternalStorage, initialPath: 'Download' },
  { id: 'documents', label: 'Documents', directory: Directory.Documents, initialPath: '' },
  { id: 'external', label: 'Stockage interne', directory: Directory.ExternalStorage, initialPath: '' },
  { id: 'app_data', label: 'Dossier App', directory: Directory.Data, initialPath: '' },
];

export interface DeviceFileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  mtime: number;
  extension: string;
  directory: Directory;
}

export function isNativeFilePickerAvailable(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

export function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx < 0) return '';
  return name.slice(idx).toLowerCase();
}

function getMimeTypeForExtension(ext: string): string {
  switch (ext) {
    case '.txt':
      return 'text/plain;charset=utf-8';
    case '.md':
    case '.markdown':
      return 'text/markdown;charset=utf-8';
    case '.pdf':
      return 'application/pdf';
    case '.docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.json':
      return 'application/json;charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}

export async function ensureStoragePermissions(): Promise<boolean> {
  if (!isNativeFilePickerAvailable()) return true;
  try {
    const status = await Filesystem.checkPermissions();
    if (status.publicStorage === 'granted') return true;
    const requested = await Filesystem.requestPermissions();
    return requested.publicStorage === 'granted';
  } catch {
    return false;
  }
}

function normalizeSubPath(rawPath: string): string {
  return rawPath
    .split('/')
    .map(part => part.trim())
    .filter(part => part && part !== '.' && part !== '..')
    .join('/');
}

export async function listDeviceFiles(
  directory: Directory,
  subPath = '',
  allowedExtensions: Set<string> = DOCUMENT_EXTENSIONS
): Promise<{
  entries: DeviceFileEntry[];
  permissionGranted: boolean;
  error?: string;
}> {
  if (!isNativeFilePickerAvailable()) {
    return {
      entries: [],
      permissionGranted: false,
      error: 'Le navigateur de stockage Capacitor est disponible uniquement sur l’application mobile.',
    };
  }

  let permissionGranted = true;
  if (directory === Directory.Documents || directory === Directory.ExternalStorage) {
    permissionGranted = await ensureStoragePermissions();
  }

  const cleanPath = normalizeSubPath(subPath);

  try {
    const result = await Filesystem.readdir({
      directory,
      path: cleanPath,
    });

    const mapped: DeviceFileEntry[] = (result.files || [])
      .filter((item: FileInfo) => Boolean(item?.name) && !item.name.startsWith('.'))
      .map((item: FileInfo) => {
        const ext = item.type === 'directory' ? '' : getExtension(item.name);
        const fullPath = cleanPath ? `${cleanPath}/${item.name}` : item.name;
        return {
          name: item.name,
          path: fullPath,
          type: item.type,
          size: Number(item.size) || 0,
          mtime: Number(item.mtime) || 0,
          extension: ext,
          directory,
        };
      })
      .filter(entry => entry.type === 'directory' || allowedExtensions.has(entry.extension));

    mapped.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
    });

    return {
      entries: mapped,
      permissionGranted,
    };
  } catch (err: any) {
    return {
      entries: [],
      permissionGranted,
      error:
        err?.message ||
        'Impossible de lire ce dossier. Utilise le sélecteur système ci-dessous pour choisir n’importe quel fichier.',
    };
  }
}

export async function readDeviceFileAsWebFile(
  entry: Pick<DeviceFileEntry, 'name' | 'path' | 'directory'>
): Promise<File> {
  const ext = getExtension(entry.name);
  const mimeType = getMimeTypeForExtension(ext);
  const isText = ext === '.txt' || ext === '.md' || ext === '.markdown' || ext === '.json';

  if (isText) {
    const res = await Filesystem.readFile({
      directory: entry.directory,
      path: entry.path,
      encoding: Encoding.UTF8,
    });
    const textContent = typeof res.data === 'string' ? res.data : await res.data.text();
    return new File([textContent], entry.name, { type: mimeType });
  }

  const res = await Filesystem.readFile({
    directory: entry.directory,
    path: entry.path,
  });

  if (res.data instanceof Blob) {
    return new File([res.data], entry.name, { type: mimeType });
  }

  const base64Clean = String(res.data || '').replace(/^data:[^;]+;base64,/, '');
  const binaryStr = atob(base64Clean);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new File([bytes], entry.name, { type: mimeType });
}
