import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PROJECT_ROOT, DATA_DIR } from '../../server/storage';
import {
  checkSupabaseIdentityStatus,
  fetchIdentityFromSupabase,
  IDENTITY_SUPABASE_ROW_ID,
  SUPABASE_IDENTITY_SQL,
  upsertIdentityToSupabase,
} from './supabaseIdentity';
import {
  ADMIN_WORKSHOP_INSTRUCTIONS,
  AGENT_SYSTEM_PROMPT,
  DEFAULT_SYSTEM_PROMPT,
  IDENTITY_RULES_FOOTER,
} from './systemPrompts';

export interface IdentitySection {
  number: number;
  title: string;
  fullHeading: string;
  content: string;
}

export interface SupabaseIdentitySyncStatus {
  configured: boolean;
  tableReady: boolean;
  inSync: boolean;
  localSha?: string;
  remoteSha?: string;
  lastCheckedAt?: string;
  lastSyncedAt?: string;
  setupSql: string;
  error?: string;
}

export interface IdentitySnapshot {
  content: string;
  sections: IdentitySection[];
  hasBackup: boolean;
  journal: string;
  lastLoadedAt: string;
  persistence: {
    primaryPath: string;
    mirrorPath: string;
    mirrorActive: boolean;
    supabase: SupabaseIdentitySyncStatus;
  };
}

export interface ResolvedIdentityContext {
  mode: 'chat' | 'agent';
  identityBlock: string;
  systemPrompt: string;
  lastLoadedAt: string;
}

export const CANONICAL_SECTION_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const IDENTITY_REPO_FILE = path.join(PROJECT_ROOT, 'src', 'identity', 'xhybris_identity.md');
export const IDENTITY_REPO_BACKUP_FILE = path.join(PROJECT_ROOT, 'src', 'identity', 'xhybris_identity.backup.md');

const MIRROR_DIR = process.env.IDENTITY_DATA_DIR?.trim()
  ? path.resolve(process.env.IDENTITY_DATA_DIR.trim())
  : DATA_DIR;

export const IDENTITY_MIRROR_FILE = path.join(MIRROR_DIR, 'xhybris_identity.md');
export const IDENTITY_MIRROR_BACKUP_FILE = path.join(MIRROR_DIR, 'xhybris_identity.backup.md');
export const IDENTITY_SYNC_STATE_FILE = path.join(MIRROR_DIR, 'xhybris_identity.sync.json');

export const MAX_IDENTITY_CHARS = 20000;
const INJECTION_SECTION_NUMBERS = new Set([1, 2, 3, 4, 5, 6, 7, 9, 10]);

interface StoredSyncState {
  tableReady?: boolean;
  syncedSha?: string;
  remoteSha?: string;
  lastSyncedAt?: string;
  lastCheckedAt?: string;
  ok?: boolean;
  error?: string;
}

let cachedRawContent = '';
let cachedPreamble = '# Identité Officielle — XHYBRIS Nova';
let cachedSections: IdentitySection[] = [];
let lastLoadedAt = new Date().toISOString();
let lastLoadedRepoMtime = 0;
let lastLoadedMirrorMtime = 0;
let syncState: StoredSyncState = {};
let bootHydrationPromise: Promise<void> | null = null;

function ensureDirExists(filePath: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function parseIdentitySections(markdown: string): {
  preamble: string;
  sections: IdentitySection[];
} {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const preambleLines: string[] = [];
  const sections: IdentitySection[] = [];
  let current: { number: number; title: string; fullHeading: string; lines: string[] } | null = null;

  for (const line of lines) {
    const match = line.match(/^##\s+(\d+)\.\s+(.+?)\s*$/);
    if (match) {
      if (current) {
        sections.push({
          number: current.number,
          title: current.title,
          fullHeading: current.fullHeading,
          content: current.lines.join('\n').trim(),
        });
      }
      current = {
        number: Number.parseInt(match[1], 10),
        title: match[2].trim(),
        fullHeading: `## ${match[1]}. ${match[2].trim()}`,
        lines: [],
      };
    } else if (current) {
      current.lines.push(line);
    } else {
      preambleLines.push(line);
    }
  }

  if (current) {
    sections.push({
      number: current.number,
      title: current.title,
      fullHeading: current.fullHeading,
      content: current.lines.join('\n').trim(),
    });
  }

  return {
    preamble: preambleLines.join('\n').trim() || '# Identité Officielle — XHYBRIS Nova',
    sections,
  };
}

export function validateIdentityMarkdown(markdown: unknown): string | null {
  if (typeof markdown !== 'string' || !markdown.trim()) {
    return "Le contenu du fichier d'identité est vide.";
  }
  if (markdown.length >= MAX_IDENTITY_CHARS) {
    return `Le fichier d'identité doit rester strictement inférieur à ${MAX_IDENTITY_CHARS} caractères (actuel : ${markdown.length}).`;
  }
  const { sections } = parseIdentitySections(markdown);
  const foundNumbers = new Set(sections.map(s => s.number));
  const missing = CANONICAL_SECTION_NUMBERS.filter(num => !foundNumbers.has(num));
  if (missing.length > 0) {
    return `Sections numérotées manquantes dans le fichier d'identité : ${missing.join(', ')}.`;
  }
  for (const sec of sections) {
    if (sec.number < 1 || sec.number > 10) continue;
    if (!sec.title.trim()) {
      return `Le titre de la section ${sec.number} ne peut pas être vide.`;
    }
  }
  return null;
}

function reconstructIdentityMarkdown(preamble: string, sections: IdentitySection[]): string {
  const ordered = [...sections].sort((a, b) => a.number - b.number);
  const blocks = ordered.map(sec => `${sec.fullHeading}\n${sec.content.trim()}`.trimEnd());
  return `${preamble.trim()}\n\n${blocks.join('\n\n')}\n`;
}

function getJournalEntryCount(markdown: string): number {
  const { sections } = parseIdentitySections(markdown);
  const sec8 = sections.find(s => s.number === 8);
  if (!sec8) return 0;
  return sec8.content
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.startsWith('- ')).length;
}

function writeMirrorFiles(content: string, previousContent?: string): void {
  try {
    ensureDirExists(IDENTITY_MIRROR_FILE);
    if (previousContent) {
      fs.writeFileSync(IDENTITY_MIRROR_BACKUP_FILE, previousContent, 'utf-8');
    }
    fs.writeFileSync(IDENTITY_MIRROR_FILE, content, 'utf-8');
  } catch (err: any) {
    console.warn('[IDENTITY] Miroir disque persistant non écrit :', err?.message || err);
  }
}

function writeRepoAndMirrorFiles(content: string, backupContent?: string): void {
  ensureDirExists(IDENTITY_REPO_FILE);
  if (backupContent) {
    fs.writeFileSync(IDENTITY_REPO_BACKUP_FILE, backupContent, 'utf-8');
  }
  fs.writeFileSync(IDENTITY_REPO_FILE, content, 'utf-8');
  writeMirrorFiles(content, backupContent);
}

function readBackupFromDisk(): string {
  if (fs.existsSync(IDENTITY_REPO_BACKUP_FILE)) {
    try {
      return fs.readFileSync(IDENTITY_REPO_BACKUP_FILE, 'utf-8');
    } catch {}
  }
  if (fs.existsSync(IDENTITY_MIRROR_BACKUP_FILE)) {
    try {
      return fs.readFileSync(IDENTITY_MIRROR_BACKUP_FILE, 'utf-8');
    } catch {}
  }
  return '';
}

export function computeIdentitySha(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function loadSyncStateFromDisk(): void {
  try {
    if (fs.existsSync(IDENTITY_SYNC_STATE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(IDENTITY_SYNC_STATE_FILE, 'utf-8'));
      if (raw && typeof raw === 'object') {
        syncState = {
          tableReady: typeof raw.tableReady === 'boolean' ? raw.tableReady : undefined,
          syncedSha: typeof raw.syncedSha === 'string' ? raw.syncedSha : undefined,
          remoteSha: typeof raw.remoteSha === 'string' ? raw.remoteSha : undefined,
          lastSyncedAt: typeof raw.lastSyncedAt === 'string' ? raw.lastSyncedAt : undefined,
          lastCheckedAt: typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : undefined,
          ok: typeof raw.ok === 'boolean' ? raw.ok : undefined,
          error: typeof raw.error === 'string' ? raw.error : undefined,
        };
      }
    }
  } catch {
    syncState = {};
  }
}

function saveSyncStateToDisk(): void {
  try {
    ensureDirExists(IDENTITY_SYNC_STATE_FILE);
    fs.writeFileSync(IDENTITY_SYNC_STATE_FILE, JSON.stringify(syncState, null, 2), 'utf-8');
  } catch (err: any) {
    console.warn('[IDENTITY] Impossible de sauvegarder l’état de sync Supabase :', err?.message || err);
  }
}

export function loadIdentityFromDisk(): void {
  let repoRaw = '';
  let repoMtime = 0;
  let mirrorRaw = '';
  let mirrorMtime = 0;

  if (fs.existsSync(IDENTITY_REPO_FILE)) {
    try {
      repoRaw = fs.readFileSync(IDENTITY_REPO_FILE, 'utf-8');
      repoMtime = fs.statSync(IDENTITY_REPO_FILE).mtimeMs;
    } catch {}
  }

  if (fs.existsSync(IDENTITY_MIRROR_FILE)) {
    try {
      mirrorRaw = fs.readFileSync(IDENTITY_MIRROR_FILE, 'utf-8');
      mirrorMtime = fs.statSync(IDENTITY_MIRROR_FILE).mtimeMs;
    } catch {}
  }

  const repoValid = repoRaw ? !validateIdentityMarkdown(repoRaw) : false;
  const mirrorValid = mirrorRaw ? !validateIdentityMarkdown(mirrorRaw) : false;

  let chosen = repoRaw;
  if (
    mirrorValid &&
    (!repoValid ||
      getJournalEntryCount(mirrorRaw) > getJournalEntryCount(repoRaw) ||
      (getJournalEntryCount(mirrorRaw) === getJournalEntryCount(repoRaw) && mirrorMtime > repoMtime))
  ) {
    chosen = mirrorRaw;
    if (chosen !== repoRaw) {
      try {
        ensureDirExists(IDENTITY_REPO_FILE);
        fs.writeFileSync(IDENTITY_REPO_FILE, chosen, 'utf-8');
        repoMtime = fs.statSync(IDENTITY_REPO_FILE).mtimeMs;
      } catch {}
    }
  } else if (repoValid && (!mirrorValid || chosen !== mirrorRaw)) {
    writeMirrorFiles(chosen);
    try {
      if (fs.existsSync(IDENTITY_MIRROR_FILE)) {
        mirrorMtime = fs.statSync(IDENTITY_MIRROR_FILE).mtimeMs;
      }
    } catch {}
  }

  if (!chosen) {
    console.warn('[IDENTITY] Aucun fichier d’identité valide trouvé.');
    cachedRawContent = '';
    cachedSections = [];
    return;
  }

  cachedRawContent = chosen;
  const parsed = parseIdentitySections(chosen);
  cachedPreamble = parsed.preamble;
  cachedSections = parsed.sections;
  lastLoadedAt = new Date().toISOString();
  lastLoadedRepoMtime = repoMtime;
  lastLoadedMirrorMtime = mirrorMtime;
}

function ensureIdentityLoaded(): void {
  if (!cachedRawContent || cachedSections.length === 0) {
    loadIdentityFromDisk();
    return;
  }
  try {
    const repoMtime = fs.existsSync(IDENTITY_REPO_FILE) ? fs.statSync(IDENTITY_REPO_FILE).mtimeMs : 0;
    const mirrorMtime = fs.existsSync(IDENTITY_MIRROR_FILE) ? fs.statSync(IDENTITY_MIRROR_FILE).mtimeMs : 0;
    if (repoMtime > lastLoadedRepoMtime || mirrorMtime > lastLoadedMirrorMtime) {
      loadIdentityFromDisk();
    }
  } catch {}
}

function hasBackupFile(): boolean {
  return fs.existsSync(IDENTITY_REPO_BACKUP_FILE) || fs.existsSync(IDENTITY_MIRROR_BACKUP_FILE);
}

async function pushIdentityToSupabase(
  content: string,
  backupContent?: string,
  updatedBy = 'admin'
): Promise<void> {
  const status = await checkSupabaseIdentityStatus();
  if (!status.ready) {
    const errMsg = status.error || 'Table public.app_identity non prête dans Supabase.';
    syncState = {
      ...syncState,
      tableReady: status.tableReady,
      lastCheckedAt: new Date().toISOString(),
      ok: false,
      error: errMsg,
    };
    saveSyncStateToDisk();
    throw new Error(errMsg);
  }

  const sha = computeIdentitySha(content);
  const saved = await upsertIdentityToSupabase({
    id: IDENTITY_SUPABASE_ROW_ID,
    content,
    backupContent: backupContent || undefined,
    contentSha: sha,
    updatedBy,
  });

  const now = new Date().toISOString();
  syncState = {
    tableReady: true,
    syncedSha: saved.contentSha || sha,
    remoteSha: saved.contentSha || sha,
    lastSyncedAt: saved.updatedAt || now,
    lastCheckedAt: now,
    ok: true,
    error: undefined,
  };
  saveSyncStateToDisk();
}

export async function initIdentityFromSupabase(): Promise<void> {
  ensureIdentityLoaded();
  try {
    const status = await checkSupabaseIdentityStatus();
    const now = new Date().toISOString();
    if (!status.ready) {
      syncState = {
        ...syncState,
        tableReady: status.tableReady,
        lastCheckedAt: now,
        ok: false,
        error: status.error,
      };
      saveSyncStateToDisk();
      return;
    }

    const fetched = await fetchIdentityFromSupabase(IDENTITY_SUPABASE_ROW_ID);
    if (fetched.record && !validateIdentityMarkdown(fetched.record.content)) {
      const remoteContent = fetched.record.content;
      const remoteBackup = fetched.record.backupContent;
      const remoteSha = fetched.record.contentSha || computeIdentitySha(remoteContent);

      writeRepoAndMirrorFiles(remoteContent, remoteBackup);
      loadIdentityFromDisk();

      syncState = {
        tableReady: true,
        syncedSha: remoteSha,
        remoteSha,
        lastSyncedAt: fetched.record.updatedAt || now,
        lastCheckedAt: now,
        ok: true,
        error: undefined,
      };
      saveSyncStateToDisk();
      console.log('[IDENTITY] Identité chargée depuis Supabase (public.app_identity).');
      return;
    }

    if (fetched.tableReady && !fetched.record && cachedRawContent) {
      await pushIdentityToSupabase(cachedRawContent, readBackupFromDisk() || undefined, 'boot-seed');
      console.log('[IDENTITY] Table app_identity initialisée avec le fichier local.');
    }
  } catch (err: any) {
    console.warn('[IDENTITY] Hydratation Supabase ignorée au démarrage :', err?.message || err);
  }
}

export async function ensureIdentityHydratedOnBoot(): Promise<void> {
  if (!bootHydrationPromise) {
    bootHydrationPromise = Promise.race([
      initIdentityFromSupabase(),
      new Promise<void>(resolve => setTimeout(resolve, 2500)),
    ]);
  }
  await bootHydrationPromise;
}

export function getIdentitySnapshot(): IdentitySnapshot {
  ensureIdentityLoaded();
  const sec8 = cachedSections.find(s => s.number === 8);
  const localSha = cachedRawContent ? computeIdentitySha(cachedRawContent) : '';
  const knownSyncedSha = syncState.remoteSha || syncState.syncedSha || '';
  const inSync = Boolean(
    syncState.tableReady &&
      syncState.ok !== false &&
      localSha &&
      knownSyncedSha &&
      localSha === knownSyncedSha
  );
  const configured = Boolean(
    process.env.SUPABASE_URL?.trim() &&
      (process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())
  );

  return {
    content: cachedRawContent,
    sections: cachedSections,
    hasBackup: hasBackupFile(),
    journal: sec8?.content || '',
    lastLoadedAt,
    persistence: {
      primaryPath: 'src/identity/xhybris_identity.md',
      mirrorPath: IDENTITY_MIRROR_FILE,
      mirrorActive: fs.existsSync(IDENTITY_MIRROR_FILE),
      supabase: {
        configured,
        tableReady: Boolean(syncState.tableReady),
        inSync,
        localSha,
        remoteSha: syncState.remoteSha,
        lastCheckedAt: syncState.lastCheckedAt,
        lastSyncedAt: syncState.lastSyncedAt,
        setupSql: SUPABASE_IDENTITY_SQL,
        error: inSync ? undefined : syncState.error,
      },
    },
  };
}

export async function getIdentitySnapshotWithRemoteCheck(): Promise<IdentitySnapshot> {
  ensureIdentityLoaded();
  try {
    const status = await checkSupabaseIdentityStatus();
    const now = new Date().toISOString();

    if (!status.ready) {
      syncState = {
        ...syncState,
        tableReady: status.tableReady,
        remoteSha: undefined,
        lastCheckedAt: now,
        ok: false,
        error: status.error,
      };
      saveSyncStateToDisk();
      return getIdentitySnapshot();
    }

    const fetched = await fetchIdentityFromSupabase(IDENTITY_SUPABASE_ROW_ID);
    const localSha = cachedRawContent ? computeIdentitySha(cachedRawContent) : '';

    if (fetched.record && !validateIdentityMarkdown(fetched.record.content)) {
      const remoteSha = fetched.record.contentSha || computeIdentitySha(fetched.record.content);
      const matches = Boolean(localSha && remoteSha === localSha);
      syncState = {
        ...syncState,
        tableReady: true,
        remoteSha,
        syncedSha: matches ? localSha : syncState.syncedSha,
        lastSyncedAt: fetched.record.updatedAt || syncState.lastSyncedAt,
        lastCheckedAt: now,
        ok: matches,
        error: matches ? undefined : syncState.error,
      };
    } else {
      syncState = {
        ...syncState,
        tableReady: fetched.tableReady,
        remoteSha: undefined,
        lastCheckedAt: now,
        ok: false,
        error: fetched.error,
      };
    }
    saveSyncStateToDisk();
  } catch (err: any) {
    syncState = {
      ...syncState,
      lastCheckedAt: new Date().toISOString(),
      ok: false,
      error: err?.message || 'Impossible de vérifier Supabase.',
    };
    saveSyncStateToDisk();
  }

  return getIdentitySnapshot();
}

export async function syncIdentityToSupabaseManual(): Promise<IdentitySnapshot> {
  ensureIdentityLoaded();
  if (!cachedRawContent) {
    throw new Error("Aucun contenu d'identité disponible à synchroniser.");
  }
  await pushIdentityToSupabase(cachedRawContent, readBackupFromDisk() || undefined, 'admin-sync');
  return getIdentitySnapshot();
}

async function persistIdentityContent(nextContent: string, updatedBy = 'admin'): Promise<IdentitySnapshot> {
  const err = validateIdentityMarkdown(nextContent);
  if (err) {
    throw new Error(err);
  }

  ensureIdentityLoaded();
  const previous = cachedRawContent;

  writeRepoAndMirrorFiles(nextContent, previous || undefined);
  loadIdentityFromDisk();

  try {
    await pushIdentityToSupabase(cachedRawContent, previous || undefined, updatedBy);
  } catch {
    const nextLocalSha = computeIdentitySha(cachedRawContent);
    const stillMatchesRemote = Boolean(syncState.remoteSha && syncState.remoteSha === nextLocalSha);
    syncState = {
      ...syncState,
      ok: stillMatchesRemote,
    };
    saveSyncStateToDisk();
  }

  return getIdentitySnapshot();
}

function formatTodayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function appendJournalLine(sections: IdentitySection[], entry: string): IdentitySection[] {
  const cleanLine = `- ${formatTodayDate()} : ${entry.trim().replace(/^-\s*/, '')}`;
  return sections.map(sec => {
    if (sec.number !== 8) return sec;
    const nextBody = sec.content.trim() ? `${sec.content.trim()}\n${cleanLine}` : cleanLine;
    return { ...sec, content: nextBody };
  });
}

export async function updateIdentitySection(
  sectionNum: number,
  action: 'append' | 'replace',
  content: string
): Promise<{ ok: true; sectionTitle: string; message: string; snapshot: IdentitySnapshot }> {
  ensureIdentityLoaded();

  if (!Number.isInteger(sectionNum) || sectionNum < 1 || sectionNum > 10) {
    throw new Error('Le numéro de section doit être compris entre 1 et 10.');
  }
  if (sectionNum === 8) {
    throw new Error("La section 8 (JOURNAL D'ÉVOLUTION) est protégée et mise à jour automatiquement.");
  }
  if (action !== 'append' && action !== 'replace') {
    throw new Error('Action invalide : utilise "append" ou "replace".');
  }

  const trimmedContent = String(content ?? '').trim();
  if (!trimmedContent) {
    throw new Error("Le texte à enregistrer dans la section ne peut pas être vide.");
  }

  const targetSection = cachedSections.find(s => s.number === sectionNum);
  if (!targetSection) {
    throw new Error(`Section ${sectionNum} introuvable dans le fichier d'identité.`);
  }

  const updatedSections = cachedSections.map(sec => {
    if (sec.number !== sectionNum) return sec;
    if (action === 'replace') {
      return { ...sec, content: trimmedContent };
    }
    const lineToAppend = trimmedContent.startsWith('- ') ? trimmedContent : `- ${trimmedContent}`;
    const merged = sec.content.trim() ? `${sec.content.trim()}\n${lineToAppend}` : lineToAppend;
    return { ...sec, content: merged };
  });

  const withJournal = appendJournalLine(
    updatedSections,
    `section ${sectionNum} (${targetSection.title}) modifiée (${action}) par XHYBRIS Nova avec l'accord de l'admin.`
  );

  const nextMarkdown = reconstructIdentityMarkdown(cachedPreamble, withJournal);
  const snapshot = await persistIdentityContent(nextMarkdown, 'agent-tool');

  return {
    ok: true,
    sectionTitle: targetSection.title,
    message: `Identité mise à jour dans la section ${sectionNum}. ${targetSection.title} (${action}).`,
    snapshot,
  };
}

export async function saveFullIdentityContent(newContent: string): Promise<IdentitySnapshot> {
  ensureIdentityLoaded();
  const validationErr = validateIdentityMarkdown(newContent);
  if (validationErr) {
    throw new Error(validationErr);
  }

  const prevJournal = cachedSections.find(s => s.number === 8)?.content.trim() || '';
  const parsed = parseIdentitySections(newContent);
  const nextJournal = parsed.sections.find(s => s.number === 8)?.content.trim() || '';

  let finalContent = newContent.trim() + '\n';
  if (nextJournal === prevJournal) {
    const withJournal = appendJournalLine(
      parsed.sections,
      "fiche d'identité mise à jour manuellement depuis l'espace admin."
    );
    const candidate = reconstructIdentityMarkdown(parsed.preamble, withJournal);
    if (!validateIdentityMarkdown(candidate)) {
      finalContent = candidate;
    }
  }

  return await persistIdentityContent(finalContent, 'admin-ui');
}

export async function restoreIdentityBackup(): Promise<IdentitySnapshot> {
  let backupRaw = readBackupFromDisk();

  if (!backupRaw) {
    const remote = await fetchIdentityFromSupabase(IDENTITY_SUPABASE_ROW_ID).catch(() => null);
    if (remote?.record?.backupContent) {
      backupRaw = remote.record.backupContent;
    }
  }

  if (!backupRaw) {
    throw new Error('Aucune version précédente (backup) disponible.');
  }

  const err = validateIdentityMarkdown(backupRaw);
  if (err) {
    throw new Error(`Le backup d'identité est invalide : ${err}`);
  }

  return await persistIdentityContent(backupRaw, 'admin-restore');
}

export function buildIdentityInjectionBlock(maxChars = 12000): string {
  ensureIdentityLoaded();
  if (cachedSections.length === 0) return '';

  const rulesFooter = IDENTITY_RULES_FOOTER;

  const rawBlocks: Array<{ number: number; title: string; lines: string[] }> = [];
  for (const sec of cachedSections) {
    if (INJECTION_SECTION_NUMBERS.has(sec.number)) {
      const lines = sec.content
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);
      rawBlocks.push({
        number: sec.number,
        title: `## ${sec.number}. ${sec.title}`,
        lines,
      });
    }
  }

  const header = '[IDENTITÉ]\n';
  const closing = '\n[FIN IDENTITÉ]';
  const overhead = header.length + rulesFooter.length + closing.length;
  const bodyBudget = Math.max(400, maxChars - overhead);

  const renderBlocks = (blocks: Array<{ number: number; title: string; lines: string[] }>) =>
    blocks.map(b => `${b.title}\n${b.lines.join('\n')}`).join('\n\n');

  let working = rawBlocks.map(b => ({ ...b, lines: [...b.lines] }));
  let body = renderBlocks(working);

  if (body.length > bodyBudget) {
    working = working.map(b => ({
      ...b,
      lines: b.lines.map(l => l.replace(/\*\*/g, '')),
    }));
    body = renderBlocks(working);
  }

  while (body.length > bodyBudget) {
    let longestIdx = -1;
    let longestLen = 0;
    for (let i = 0; i < working.length; i++) {
      if (working[i].lines.length > 2) {
        const secLen = working[i].lines.join('\n').length;
        if (secLen > longestLen) {
          longestLen = secLen;
          longestIdx = i;
        }
      }
    }
    if (longestIdx === -1) break;
    const mid = Math.floor(working[longestIdx].lines.length / 2);
    working[longestIdx].lines.splice(mid, 1);
    body = renderBlocks(working);
  }

  while (body.length > bodyBudget) {
    let longestIdx = -1;
    let longestLineLen = 40;
    for (let i = 0; i < working.length; i++) {
      const lineLen = working[i].lines[0]?.length || 0;
      if (lineLen > longestLineLen) {
        longestLineLen = lineLen;
        longestIdx = i;
      }
    }
    if (longestIdx === -1) break;
    const prev = working[longestIdx].lines[0];
    const cut = Math.max(20, prev.length - 40);
    working[longestIdx].lines[0] = prev.slice(0, cut).trimEnd() + '...';
    body = renderBlocks(working);
  }

  if (body.length > bodyBudget) {
    body = body.slice(0, Math.max(0, bodyBudget - 3)).trimEnd() + '...';
  }

  const fullBlock = `${header}${body}${rulesFooter}${closing}`;
  return fullBlock.length <= maxChars ? fullBlock : fullBlock.slice(0, maxChars);
}

export function getEffectiveDefaultSystemPrompt(basePrompt = DEFAULT_SYSTEM_PROMPT): string {
  const identityBlock = buildIdentityInjectionBlock(12000);
  if (!identityBlock) return basePrompt;
  return `${identityBlock}\n\n${basePrompt}`;
}

export function getEffectiveAgentSystemPrompt(
  basePrompt = AGENT_SYSTEM_PROMPT,
  isAdminAuthenticated = false
): string {
  const identityBlock = buildIdentityInjectionBlock(12000);
  const adminInstructions = isAdminAuthenticated ? ADMIN_WORKSHOP_INSTRUCTIONS : '';

  if (!identityBlock) {
    return `${basePrompt}${adminInstructions}`;
  }
  return `${identityBlock}\n\n${basePrompt}${adminInstructions}`;
}

/**
 * Point d'entrée unifié du domaine Identity (Maillon 1 : "Qui suis-je ?").
 * Garantit l'hydratation depuis Supabase/disque et résout le bloc [IDENTITÉ] + le prompt actif.
 */
export async function resolveIdentityContext(options: {
  mode: 'chat' | 'agent';
  basePrompt?: string;
  isAdmin?: boolean;
  maxChars?: number;
}): Promise<ResolvedIdentityContext> {
  await ensureIdentityHydratedOnBoot();
  const maxChars = options.maxChars ?? 12000;
  const identityBlock = buildIdentityInjectionBlock(maxChars);

  if (options.mode === 'agent') {
    const basePrompt = options.basePrompt || AGENT_SYSTEM_PROMPT;
    const adminInstructions = options.isAdmin ? ADMIN_WORKSHOP_INSTRUCTIONS : '';
    const systemPrompt = identityBlock
      ? `${identityBlock}\n\n${basePrompt}${adminInstructions}`
      : `${basePrompt}${adminInstructions}`;
    return {
      mode: 'agent',
      identityBlock,
      systemPrompt,
      lastLoadedAt,
    };
  }

  const basePrompt = options.basePrompt || DEFAULT_SYSTEM_PROMPT;
  const systemPrompt = identityBlock ? `${identityBlock}\n\n${basePrompt}` : basePrompt;
  return {
    mode: 'chat',
    identityBlock,
    systemPrompt,
    lastLoadedAt,
  };
}

// Chargement initial au démarrage du module serveur
loadSyncStateFromDisk();
loadIdentityFromDisk();
