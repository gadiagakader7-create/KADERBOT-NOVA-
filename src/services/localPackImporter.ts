import JSZip from 'jszip';
import { addDocs, getTextByteSize, listDocs } from './libraryService';

export interface LibraryPackManifest {
  packId: string;
  name?: string;
  version: string;
  kind: 'library';
  language?: string;
  documentCount: number;
  archiveSha256?: string;
  sha256?: { archive?: string; documents?: string };
  [key: string]: unknown;
}

export interface LibraryPackDocument {
  id: string;
  title: string;
  text: string;
  category?: string;
  language?: string;
  source?: string;
  sourceUrl?: string;
  license?: string;
  packVersion?: string;
  [key: string]: unknown;
}

export interface ImportLibraryPackOptions {
  /** Hash attendu de l’archive téléchargée, fourni par le catalogue ou le serveur. */
  expectedSha256?: string;
  /** Refuse le pack si le nombre de fiches ne correspond pas au manifeste. */
  requireManifestCount?: boolean;
}

export interface ImportLibraryPackResult {
  packId: string;
  packVersion: string;
  imported: number;
  replaced: number;
  bytes: number;
  sha256: string;
}

type PackSource = Blob | ArrayBuffer | Uint8Array;

function asBytes(source: PackSource): Promise<Uint8Array> {
  if (source instanceof Blob) {
    return source.arrayBuffer().then(buffer => new Uint8Array(buffer));
  }
  if (source instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(source));
  return Promise.resolve(new Uint8Array(source));
}

async function sha256(bytes: Uint8Array): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('La vérification cryptographique n’est pas disponible dans ce navigateur.');
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function decodeTarString(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes).replace(/\0.*$/, '').trim();
}

async function readPackEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  // Le pilote est distribué en tar.gz. DecompressionStream évite d’ajouter une
  // dépendance lourde à l’APK et fonctionne dans les navigateurs modernes.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Ce navigateur ne sait pas décompresser les packs gzip.');
    }
    const compressed = new Blob([bytes as BlobPart]).stream();
    const decompressed = compressed.pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(decompressed).arrayBuffer());
  }

  // Les archives ZIP restent acceptées pour les prochains formats de packs.
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = await JSZip.loadAsync(bytes);
    const entries = new Map<string, Uint8Array>();
    for (const name of Object.keys(zip.files)) {
      if (!zip.files[name].dir) entries.set(name, await zip.files[name].async('uint8array'));
    }
    return entries;
  }

  const entries = new Map<string, Uint8Array>();
  for (let offset = 0; offset + 512 <= bytes.length; offset += 512) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) break;
    const name = decodeTarString(header.subarray(0, 100));
    const sizeText = decodeTarString(header.subarray(124, 136)).replace(/[^0-7]/g, '');
    const size = sizeText ? parseInt(sizeText, 8) : 0;
    const contentStart = offset + 512;
    const contentEnd = contentStart + size;
    if (!name || contentEnd > bytes.length) throw new Error('Archive tar invalide ou tronquée.');
    entries.set(name, bytes.slice(contentStart, contentEnd));
    offset = contentStart + Math.ceil(size / 512) * 512 - 512;
  }
  return entries;
}

function parseManifest(raw: string): LibraryPackManifest {
  let parsed: Partial<LibraryPackManifest>;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Le manifeste du pack est un JSON invalide.');
  }

  if (
    !parsed ||
    (typeof parsed.packId !== 'string' && typeof (parsed as { id?: unknown }).id !== 'string') ||
    typeof parsed.version !== 'string' ||
    parsed.kind !== 'library' ||
    !Number.isInteger(parsed.documentCount) ||
    (parsed.documentCount as number) < 0
  ) {
    throw new Error('Le manifeste du pack est incomplet ou incompatible avec XHYBRIS Nova.');
  }

  const manifest = parsed as LibraryPackManifest & { id?: string };
  return { ...manifest, packId: manifest.packId || manifest.id! };
}

function parseDocuments(raw: string, manifest: LibraryPackManifest): LibraryPackDocument[] {
  const documents: LibraryPackDocument[] = [];
  const seenIds = new Set<string>();

  for (const [index, line] of raw.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;

    let candidate: Partial<LibraryPackDocument>;
    try {
      candidate = JSON.parse(line);
    } catch {
      throw new Error(`La fiche ${index + 1} du pack est un JSON invalide.`);
    }

    if (
      !candidate ||
      typeof candidate.id !== 'string' ||
      !candidate.id.trim() ||
      typeof candidate.title !== 'string' ||
      !candidate.title.trim() ||
      typeof candidate.text !== 'string' ||
      !candidate.text.trim()
    ) {
      throw new Error(`La fiche ${index + 1} du pack ne respecte pas le format attendu.`);
    }
    if (seenIds.has(candidate.id)) {
      throw new Error(`Le pack contient un identifiant en double : ${candidate.id}.`);
    }

    seenIds.add(candidate.id);
    documents.push({
      ...candidate,
      packVersion: typeof candidate.packVersion === 'string' ? candidate.packVersion : manifest.version,
    } as LibraryPackDocument);
  }

  if (documents.length !== manifest.documentCount) {
    throw new Error(
      `Le nombre de fiches ne correspond pas au manifeste (${documents.length}/${manifest.documentCount}).`
    );
  }
  return documents;
}

/**
 * Vérifie puis importe un pack .tar.gz contenant manifest.json et documents.ndjson.
 * Aucun téléchargement n’est effectué et aucun import n’est lancé automatiquement :
 * l’interface appelle explicitement cette fonction après l’accord de l’utilisateur.
 */
export async function importLibraryPack(
  source: PackSource,
  options: ImportLibraryPackOptions = {}
): Promise<ImportLibraryPackResult> {
  const bytes = await asBytes(source);
  const archiveHash = await sha256(bytes);
  const expectedHash = options.expectedSha256?.toLowerCase().trim();

  if (expectedHash && archiveHash !== expectedHash) {
    throw new Error('Le hash SHA-256 du pack ne correspond pas à la valeur attendue. Import annulé.');
  }

  const entries = await readPackEntries(bytes);
  const manifestBytes = entries.get('manifest.json');
  const documentsBytes = entries.get('documents.ndjson');
  if (!manifestBytes || !documentsBytes) {
    throw new Error('Pack invalide : manifest.json ou documents.ndjson est absent.');
  }

  const manifest = parseManifest(new TextDecoder().decode(manifestBytes));
  const documents = parseDocuments(new TextDecoder().decode(documentsBytes), manifest);
  if (options.requireManifestCount !== false && documents.length !== manifest.documentCount) {
    throw new Error('Le manifeste du pack ne correspond pas à son contenu.');
  }

  const existingDocs = await listDocs();
  const existingDocIds = new Set(existingDocs.map(doc => doc.id));
  const replacedCount = documents.reduce(
    (count, document) => count + (existingDocIds.has(document.id) ? 1 : 0),
    0
  );
  const now = new Date().toISOString();
  const libraryDocuments = documents.map(document => ({
    id: document.id,
    name: document.title,
    type: 'encyclopedia',
    size: getTextByteSize(document.text),
    addedAt: now,
    text: document.text,
    source: document.source,
    sourceUrl: document.sourceUrl,
    license: document.license,
    packId: manifest.packId,
    packVersion: document.packVersion || manifest.version,
    category: document.category,
    language: document.language || manifest.language,
  }));

  await addDocs(libraryDocuments);

  return {
    packId: manifest.packId,
    packVersion: manifest.version,
    imported: libraryDocuments.length,
    replaced: replacedCount,
    bytes: libraryDocuments.reduce((sum, document) => sum + document.size, 0),
    sha256: archiveHash,
  };
}
