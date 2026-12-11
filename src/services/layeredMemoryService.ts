import {
  EpisodicMemoryRecord,
  LayeredMemorySnapshot,
  LongTermMemoryCategory,
  LongTermMemoryRecord,
  MemoryExtractionResult,
  WorkingMemoryRecord,
} from '../types/memory';
import { listNotes } from './personalMemory';
import { normalizeSearchTerm, searchRecords } from './miniSearch';
import { resolveApiUrl } from './apiService';

const DB_NAME = 'xhybris_layered_memory';
const DB_VERSION = 1;
const STORE_WORKING = 'working';
const STORE_EPISODIC = 'episodic';
const STORE_LONG_TERM = 'long_term';
const STORE_PENDING_DELETES = 'pending_deletes';

const PROFILE_STORAGE_KEY = 'xhybris_memory_profile_key';
const LAST_SYNC_STORAGE_KEY = 'xhybris_memory_last_synced_at';
const LEGACY_MIGRATION_KEY = 'xhybris_layered_migrated_v1';

type MemoryStoreName =
  | typeof STORE_WORKING
  | typeof STORE_EPISODIC
  | typeof STORE_LONG_TERM
  | typeof STORE_PENDING_DELETES;

interface PendingDeleteRecord {
  id: string; // `${layer}:${recordId}`
  layer: 'working' | 'episodic' | 'longTerm';
  recordId: string;
  deletedAt: string;
}

export function getMemoryProfileKey(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY) || '';
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_.-]/g, '_');
    return cleaned || 'default';
  } catch {
    return 'default';
  }
}

export function setMemoryProfileKey(profileKey: string): string {
  const cleaned = profileKey.trim().replace(/[^a-zA-Z0-9_.-]/g, '_') || 'default';
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, cleaned);
    } catch {}
  }
  return cleaned;
}

function openMemoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponible dans cet environnement.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_WORKING)) {
        db.createObjectStore(STORE_WORKING, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_EPISODIC)) {
        db.createObjectStore(STORE_EPISODIC, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LONG_TERM)) {
        db.createObjectStore(STORE_LONG_TERM, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_DELETES)) {
        db.createObjectStore(STORE_PENDING_DELETES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Impossible d’ouvrir la mémoire 3 couches.'));
  });
}

function runTx<T>(
  storeName: MemoryStoreName,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore, resolve: (val: T) => void, reject: (err: any) => void) => void
): Promise<T> {
  return openMemoryDb().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        tx.oncomplete = () => db.close();
        tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('Erreur IndexedDB mémoire'));
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error || new Error('Transaction IndexedDB annulée'));
        };
        executor(store, resolve, reject);
      })
  );
}

async function getAllFromStore<T>(storeName: MemoryStoreName): Promise<T[]> {
  try {
    return await runTx<T[]>(storeName, 'readonly', (store, resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function putManyInStore<T>(storeName: MemoryStoreName, items: T[]): Promise<void> {
  if (items.length === 0) return;
  await runTx<void>(storeName, 'readwrite', (store, resolve, reject) => {
    for (const item of items) {
      store.put(item);
    }
    resolve();
    void reject;
  });
}

async function deleteFromStore(storeName: MemoryStoreName, id: string): Promise<void> {
  await runTx<void>(storeName, 'readwrite', (store, resolve, reject) => {
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function migrateLegacyPersonalNotesOnce(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(LEGACY_MIGRATION_KEY) === '1') return;
    const legacyNotes = await listNotes().catch(() => []);
    if (legacyNotes.length > 0) {
      const profileKey = getMemoryProfileKey();
      const existing = await getAllFromStore<LongTermMemoryRecord>(STORE_LONG_TERM);
      const existingIds = new Set(existing.map(e => e.id));
      const toInsert: LongTermMemoryRecord[] = [];
      for (const note of legacyNotes) {
        const id = `ltm_legacy_${note.id}`;
        if (existingIds.has(id)) continue;
        const alreadySimilar = existing.some(
          e =>
            normalizeSearchTerm(e.subject) === normalizeSearchTerm(note.title) &&
            normalizeSearchTerm(e.content) === normalizeSearchTerm(note.body)
        );
        if (alreadySimilar) continue;
        toInsert.push({
          id,
          profileKey,
          category: note.source === 'fait' ? 'profil' : 'connaissance',
          subject: note.title || 'Note personnelle',
          content: note.body,
          importance: note.source === 'fait' ? 4 : 3,
          confidence: 0.9,
          reinforcements: 1,
          source: 'outil',
          pinned: false,
          createdAt: note.createdAt || new Date().toISOString(),
          updatedAt: note.createdAt || new Date().toISOString(),
          lastAccessedAt: new Date().toISOString(),
          syncStatus: 'pending',
        });
      }
      if (toInsert.length > 0) {
        await putManyInStore(STORE_LONG_TERM, toInsert);
      }
    }
    window.localStorage.setItem(LEGACY_MIGRATION_KEY, '1');
  } catch {}
}

export async function getLocalLayeredMemorySnapshot(profileKey = getMemoryProfileKey()): Promise<LayeredMemorySnapshot> {
  await migrateLegacyPersonalNotesOnce();
  const [workingAll, episodicAll, longTermAll] = await Promise.all([
    getAllFromStore<WorkingMemoryRecord>(STORE_WORKING),
    getAllFromStore<EpisodicMemoryRecord>(STORE_EPISODIC),
    getAllFromStore<LongTermMemoryRecord>(STORE_LONG_TERM),
  ]);

  let lastSyncedAt: string | undefined;
  if (typeof window !== 'undefined') {
    lastSyncedAt = window.localStorage.getItem(LAST_SYNC_STORAGE_KEY) || undefined;
  }

  return {
    profileKey,
    working: workingAll
      .filter(w => !profileKey || w.profileKey === profileKey)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    episodic: episodicAll
      .filter(e => !profileKey || e.profileKey === profileKey)
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)),
    longTerm: longTermAll
      .filter(l => !profileKey || l.profileKey === profileKey)
      .sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (b.importance !== a.importance) return b.importance - a.importance;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      }),
    lastSyncedAt,
  };
}

export async function upsertWorkingMemoryLocal(
  input: Omit<WorkingMemoryRecord, 'id' | 'profileKey' | 'updatedAt'> & {
    id?: string;
    profileKey?: string;
    updatedAt?: string;
  }
): Promise<WorkingMemoryRecord> {
  const profileKey = input.profileKey || getMemoryProfileKey();
  const id = input.id || `${profileKey}::${input.threadId}`;
  const record: WorkingMemoryRecord = {
    id,
    profileKey,
    threadId: input.threadId,
    activeGoal: input.activeGoal.trim().slice(0, 400),
    activeEntities: Array.from(new Set(input.activeEntities.map(s => s.trim()).filter(Boolean))).slice(0, 14),
    scratchpad: Array.from(new Set(input.scratchpad.map(s => s.trim()).filter(Boolean))).slice(0, 10),
    recentTurnsCount: Math.max(0, input.recentTurnsCount || 0),
    updatedAt: input.updatedAt || new Date().toISOString(),
    syncStatus: input.syncStatus || 'pending',
  };
  await putManyInStore(STORE_WORKING, [record]);
  return record;
}

export async function upsertEpisodicMemoryLocal(
  input: Omit<EpisodicMemoryRecord, 'id' | 'profileKey' | 'updatedAt'> & {
    id?: string;
    profileKey?: string;
    updatedAt?: string;
  }
): Promise<EpisodicMemoryRecord> {
  const profileKey = input.profileKey || getMemoryProfileKey();
  const id = input.id || `ep_${profileKey}_${input.threadId}`;
  const record: EpisodicMemoryRecord = {
    id,
    profileKey,
    threadId: input.threadId,
    threadTitle: input.threadTitle.trim().slice(0, 160),
    summary: input.summary.trim().slice(0, 1200),
    topics: Array.from(new Set(input.topics.map(t => t.trim()).filter(Boolean))).slice(0, 10),
    outcome: input.outcome?.trim().slice(0, 400) || undefined,
    importance: Math.max(1, Math.min(5, Math.round(input.importance || 3))),
    messageCount: Math.max(0, input.messageCount || 0),
    pinned: Boolean(input.pinned),
    archived: Boolean(input.archived),
    occurredAt: input.occurredAt || new Date().toISOString(),
    updatedAt: input.updatedAt || new Date().toISOString(),
    syncStatus: input.syncStatus || 'pending',
  };
  await putManyInStore(STORE_EPISODIC, [record]);
  return record;
}

export async function upsertLongTermMemoryLocal(input: {
  id?: string;
  replaceId?: string;
  profileKey?: string;
  category: LongTermMemoryCategory;
  subject: string;
  content: string;
  importance?: number;
  confidence?: number;
  source?: LongTermMemoryRecord['source'];
  sourceEpisodeId?: string;
  pinned?: boolean;
  syncStatus?: LongTermMemoryRecord['syncStatus'];
}): Promise<LongTermMemoryRecord> {
  const profileKey = input.profileKey || getMemoryProfileKey();
  const existing = await getAllFromStore<LongTermMemoryRecord>(STORE_LONG_TERM);
  const now = new Date().toISOString();

  const cleanSubject = input.subject.trim().slice(0, 140);
  const cleanContent = input.content.trim().slice(0, 1600);
  const normSubj = normalizeSearchTerm(cleanSubject);
  const normContent = normalizeSearchTerm(cleanContent);

  const matchById = input.replaceId
    ? existing.find(item => item.id === input.replaceId)
    : input.id
    ? existing.find(item => item.id === input.id)
    : undefined;

  const matchByExactSubject =
    matchById ||
    existing.find(
      item =>
        item.profileKey === profileKey &&
        item.category === input.category &&
        normalizeSearchTerm(item.subject) === normSubj
    ) ||
    existing.find(
      item =>
        item.profileKey === profileKey &&
        normalizeSearchTerm(item.content) === normContent
    );

  const episodeIds = new Set(matchByExactSubject?.sourceEpisodeIds || []);
  if (input.sourceEpisodeId) episodeIds.add(input.sourceEpisodeId);

  const record: LongTermMemoryRecord = {
    id:
      matchByExactSubject?.id ||
      input.id ||
      `ltm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    profileKey,
    category: input.category,
    subject: cleanSubject || matchByExactSubject?.subject || 'Mémoire',
    content: cleanContent,
    importance: Math.max(
      1,
      Math.min(5, Math.round(input.importance ?? matchByExactSubject?.importance ?? 3))
    ),
    confidence: Math.max(0.1, Math.min(1, Number(input.confidence ?? matchByExactSubject?.confidence ?? 0.85))),
    reinforcements: matchByExactSubject ? matchByExactSubject.reinforcements + 1 : 1,
    source: input.source || matchByExactSubject?.source || 'auto',
    sourceEpisodeIds: Array.from(episodeIds).slice(-12),
    pinned: input.pinned ?? matchByExactSubject?.pinned ?? false,
    createdAt: matchByExactSubject?.createdAt || now,
    updatedAt: now,
    lastAccessedAt: now,
    syncStatus: input.syncStatus || 'pending',
  };

  await putManyInStore(STORE_LONG_TERM, [record]);
  return record;
}

export async function deleteLocalMemoryRecord(
  layer: 'working' | 'episodic' | 'longTerm',
  id: string
): Promise<void> {
  const storeName: MemoryStoreName =
    layer === 'working'
      ? STORE_WORKING
      : layer === 'episodic'
      ? STORE_EPISODIC
      : STORE_LONG_TERM;

  await deleteFromStore(storeName, id);
  await putManyInStore<PendingDeleteRecord>(STORE_PENDING_DELETES, [
    {
      id: `${layer}:${id}`,
      layer,
      recordId: id,
      deletedAt: new Date().toISOString(),
    },
  ]);
}

function mergeByTimestamp<T extends { id: string; updatedAt: string; syncStatus?: string }>(
  localItems: T[],
  remoteItems: T[],
  pendingDeleteIds: Set<string>
): T[] {
  const merged = new Map<string, T>();
  for (const item of remoteItems) {
    if (pendingDeleteIds.has(item.id)) continue;
    merged.set(item.id, { ...item, syncStatus: 'synced' });
  }
  for (const local of localItems) {
    if (pendingDeleteIds.has(local.id)) continue;
    const remote = merged.get(local.id);
    if (!remote) {
      merged.set(local.id, local);
      continue;
    }
    const localTs = Date.parse(local.updatedAt || '');
    const remoteTs = Date.parse(remote.updatedAt || '');
    if (Number.isFinite(localTs) && (!Number.isFinite(remoteTs) || localTs > remoteTs)) {
      merged.set(local.id, local);
    }
  }
  return Array.from(merged.values());
}

let syncInFlight: Promise<{ synced: boolean; snapshot: LayeredMemorySnapshot; error?: string }> | null = null;

export async function syncLayeredMemoryWithSupabase(
  profileKey = getMemoryProfileKey()
): Promise<{ synced: boolean; snapshot: LayeredMemorySnapshot; error?: string }> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const localSnapshot = await getLocalLayeredMemorySnapshot(profileKey);
    const pendingDeletes = await getAllFromStore<PendingDeleteRecord>(STORE_PENDING_DELETES);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { synced: false, snapshot: localSnapshot, error: 'Hors-ligne : modifications conservées en local.' };
    }

    const delWorking = pendingDeletes.filter(d => d.layer === 'working').map(d => d.recordId);
    const delEpisodic = pendingDeletes.filter(d => d.layer === 'episodic').map(d => d.recordId);
    const delLongTerm = pendingDeletes.filter(d => d.layer === 'longTerm').map(d => d.recordId);

    const pendingWorking = localSnapshot.working.filter(w => w.syncStatus !== 'synced');
    const pendingEpisodic = localSnapshot.episodic.filter(e => e.syncStatus !== 'synced');
    const pendingLongTerm = localSnapshot.longTerm.filter(l => l.syncStatus !== 'synced');

    try {
      const res = await fetch(resolveApiUrl('/api/memory/layered/sync'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileKey,
          working: pendingWorking,
          episodic: pendingEpisodic,
          longTerm: pendingLongTerm,
          deleted: {
            working: delWorking,
            episodic: delEpisodic,
            longTerm: delLongTerm,
          },
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || !data?.supabaseReady) {
        return {
          synced: false,
          snapshot: localSnapshot,
          error: data?.reason || data?.error || `Sync Supabase indisponible (${res.status})`,
        };
      }

      const deletedSetWorking = new Set(delWorking);
      const deletedSetEpisodic = new Set(delEpisodic);
      const deletedSetLongTerm = new Set(delLongTerm);

      const mergedWorking = mergeByTimestamp(
        localSnapshot.working.map(w => ({ ...w, syncStatus: 'synced' as const })),
        Array.isArray(data.working) ? data.working : [],
        deletedSetWorking
      );
      const mergedEpisodic = mergeByTimestamp(
        localSnapshot.episodic.map(e => ({ ...e, syncStatus: 'synced' as const })),
        Array.isArray(data.episodic) ? data.episodic : [],
        deletedSetEpisodic
      );
      const mergedLongTerm = mergeByTimestamp(
        localSnapshot.longTerm.map(l => ({ ...l, syncStatus: 'synced' as const })),
        Array.isArray(data.longTerm) ? data.longTerm : [],
        deletedSetLongTerm
      );

      await Promise.all([
        putManyInStore(STORE_WORKING, mergedWorking),
        putManyInStore(STORE_EPISODIC, mergedEpisodic),
        putManyInStore(STORE_LONG_TERM, mergedLongTerm),
        ...pendingDeletes.map(d => deleteFromStore(STORE_PENDING_DELETES, d.id).catch(() => {})),
      ]);

      if (typeof window !== 'undefined' && typeof data.syncedAt === 'string') {
        window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, data.syncedAt);
      }

      const fresh = await getLocalLayeredMemorySnapshot(profileKey);
      return { synced: true, snapshot: fresh };
    } catch (err: any) {
      return {
        synced: false,
        snapshot: localSnapshot,
        error: err?.message || 'Erreur réseau lors de la synchronisation Supabase.',
      };
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

export async function buildLayeredMemoryContext(params: {
  query: string;
  threadId?: string | null;
  maxChars?: number;
}): Promise<string> {
  const maxChars = params.maxChars ?? 4500;
  const snapshot = await getLocalLayeredMemorySnapshot();
  const threadId = params.threadId || '';
  const query = (params.query || '').trim();

  const sections: string[] = [];

  // 1. COUCHE MÉMOIRE DE TRAVAIL (thread courant uniquement)
  const working = threadId
    ? snapshot.working.find(w => w.threadId === threadId)
    : undefined;
  if (working && (working.activeGoal || working.activeEntities.length > 0 || working.scratchpad.length > 0)) {
    const wLines: string[] = ['[1. MÉMOIRE DE TRAVAIL — SESSION EN COURS]'];
    if (working.activeGoal) wLines.push(`- Objectif actif : ${working.activeGoal}`);
    if (working.activeEntities.length > 0) {
      wLines.push(`- Entités / sujets actifs : ${working.activeEntities.join(', ')}`);
    }
    if (working.scratchpad.length > 0) {
      wLines.push(`- Points en cours : ${working.scratchpad.slice(-4).join(' | ')}`);
    }
    sections.push(wLines.join('\n'));
  }

  // 2. COUCHE MÉMOIRE LONG TERME (profil essentiel + rappel pertinent MiniSearch)
  if (snapshot.longTerm.length > 0) {
    const coreFacts = snapshot.longTerm
      .filter(l => l.pinned || l.importance >= 4)
      .slice(0, 8);

    const matchedLongTerm = query
      ? searchRecords(
          snapshot.longTerm.map(item => ({
            ...item,
            id: item.id,
            title: `${item.category} ${item.subject}`,
            text: item.content,
          })),
          query,
          { fields: ['title', 'text'], limit: 8 }
        )
      : [];

    const selectedMap = new Map<string, LongTermMemoryRecord>();
    for (const f of [...coreFacts, ...matchedLongTerm]) {
      selectedMap.set(f.id, f);
    }
    // Si aucune correspondance spécifique, garder au moins les 6 plus récents/importants
    if (selectedMap.size < 6) {
      for (const f of snapshot.longTerm.slice(0, 6)) {
        selectedMap.set(f.id, f);
      }
    }

    const selectedFacts = Array.from(selectedMap.values()).slice(0, 12);
    if (selectedFacts.length > 0) {
      const ltLines = ['[3. MÉMOIRE LONG TERME — FAITS & PRÉFÉRENCES DURABLES]'];
      for (const item of selectedFacts) {
        ltLines.push(`- [${item.category}] ${item.subject} : ${item.content}`);
      }
      sections.push(ltLines.join('\n'));
    }
  }

  // 3. COUCHE MÉMOIRE ÉPISODIQUE (épisodes passés pertinents via MiniSearch + récents)
  const pastEpisodes = snapshot.episodic.filter(e => !e.archived && e.threadId !== threadId);
  if (pastEpisodes.length > 0) {
    const matchedEpisodes = query
      ? searchRecords(
          pastEpisodes.map(ep => ({
            ...ep,
            id: ep.id,
            title: `${ep.threadTitle} ${ep.topics.join(' ')}`,
            text: `${ep.summary} ${ep.outcome || ''}`,
          })),
          query,
          { fields: ['title', 'text'], limit: 4 }
        )
      : [];

    const epMap = new Map<string, EpisodicMemoryRecord>();
    for (const ep of matchedEpisodes) epMap.set(ep.id, ep);
    for (const ep of pastEpisodes.filter(e => e.pinned || e.importance >= 4).slice(0, 2)) {
      epMap.set(ep.id, ep);
    }
    if (epMap.size === 0) {
      for (const ep of pastEpisodes.slice(0, 2)) epMap.set(ep.id, ep);
    }

    const selectedEpisodes = Array.from(epMap.values()).slice(0, 4);
    if (selectedEpisodes.length > 0) {
      const epLines = ['[2. MÉMOIRE ÉPISODIQUE — SOUVENIRS DATÉS D’ANCIENNES DISCUSSIONS]'];
      for (const ep of selectedEpisodes) {
        const dateLabel = ep.occurredAt.slice(0, 10);
        const outSuffix = ep.outcome ? ` (Résultat : ${ep.outcome})` : '';
        epLines.push(`- [${dateLabel}] ${ep.threadTitle || 'Discussion'} : ${ep.summary}${outSuffix}`);
      }
      sections.push(epLines.join('\n'));
    }
  }

  if (sections.length === 0) return '';
  return sections.join('\n\n').slice(0, maxChars);
}

export async function processTurnLayeredMemory(params: {
  threadId: string;
  threadTitle: string;
  userPrompt: string;
  assistantResponse: string;
  recentHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  messageCount?: number;
  skipRemoteExtract?: boolean;
}): Promise<void> {
  const profileKey = getMemoryProfileKey();
  const snapshot = await getLocalLayeredMemorySnapshot(profileKey);
  const existingWorking = snapshot.working.find(w => w.threadId === params.threadId);

  // Mise à jour immédiate de la mémoire de travail locale (non bloquante)
  await upsertWorkingMemoryLocal({
    id: `${profileKey}::${params.threadId}`,
    profileKey,
    threadId: params.threadId,
    activeGoal: params.userPrompt.trim().slice(0, 180) || existingWorking?.activeGoal || '',
    activeEntities: existingWorking?.activeEntities || [],
    scratchpad: existingWorking?.scratchpad || [],
    recentTurnsCount: params.messageCount ?? (existingWorking?.recentTurnsCount || 0) + 2,
    syncStatus: 'pending',
  });

  if (params.skipRemoteExtract) {
    void syncLayeredMemoryWithSupabase(profileKey);
    return;
  }

  try {
    const res = await fetch(resolveApiUrl('/api/memory/layered/extract'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        threadId: params.threadId,
        threadTitle: params.threadTitle,
        userPrompt: params.userPrompt,
        assistantResponse: params.assistantResponse,
        recentHistory: (params.recentHistory || []).slice(-4),
        existingLongTerm: snapshot.longTerm.slice(0, 40).map(item => ({
          id: item.id,
          category: item.category,
          subject: item.subject,
          content: item.content,
        })),
        existingWorking: existingWorking
          ? {
              activeGoal: existingWorking.activeGoal,
              activeEntities: existingWorking.activeEntities,
              scratchpad: existingWorking.scratchpad,
            }
          : undefined,
      }),
    });

    const data = await res.json().catch(() => null);
    const extraction = data?.extraction as MemoryExtractionResult | undefined;
    if (res.ok && extraction) {
      if (extraction.working) {
        await upsertWorkingMemoryLocal({
          id: `${profileKey}::${params.threadId}`,
          profileKey,
          threadId: params.threadId,
          activeGoal: extraction.working.activeGoal || params.userPrompt.slice(0, 180),
          activeEntities: extraction.working.activeEntities || [],
          scratchpad: extraction.working.scratchpad || [],
          recentTurnsCount: params.messageCount ?? (existingWorking?.recentTurnsCount || 0) + 2,
          syncStatus: 'pending',
        });
      }

      const episodeId = `ep_${profileKey}_${params.threadId}`;
      if (extraction.episodic?.summary) {
        const existingEp = snapshot.episodic.find(e => e.id === episodeId);
        await upsertEpisodicMemoryLocal({
          id: episodeId,
          profileKey,
          threadId: params.threadId,
          threadTitle: params.threadTitle || existingEp?.threadTitle || params.userPrompt.slice(0, 50),
          summary: extraction.episodic.summary,
          topics: extraction.episodic.topics || [],
          outcome: extraction.episodic.outcome,
          importance: extraction.episodic.importance || 3,
          messageCount: params.messageCount ?? (existingEp?.messageCount || 0) + 2,
          pinned: existingEp?.pinned || false,
          archived: existingEp?.archived || false,
          occurredAt: existingEp?.occurredAt || new Date().toISOString(),
          syncStatus: 'pending',
        });
      }

      if (Array.isArray(extraction.longTermFacts)) {
        for (const fact of extraction.longTermFacts) {
          await upsertLongTermMemoryLocal({
            profileKey,
            replaceId: fact.action === 'replace' ? fact.replaceId : undefined,
            category: fact.category,
            subject: fact.subject,
            content: fact.content,
            importance: fact.importance,
            confidence: fact.confidence,
            source: 'auto',
            sourceEpisodeId: episodeId,
            syncStatus: 'pending',
          });
        }
      }
    }
  } catch {
    // Le mode hors-ligne conserve au minimum la mémoire de travail locale
  }

  void syncLayeredMemoryWithSupabase(profileKey);
}

export async function consolidateEpisodicMemoriesLocal(
  profileKey = getMemoryProfileKey()
): Promise<{ promotedCount: number }> {
  const snapshot = await getLocalLayeredMemorySnapshot(profileKey);
  const topicEpisodes = new Map<string, EpisodicMemoryRecord[]>();

  for (const ep of snapshot.episodic) {
    if (ep.archived) continue;
    for (const rawTopic of ep.topics) {
      const key = normalizeSearchTerm(rawTopic);
      if (key.length < 3) continue;
      const list = topicEpisodes.get(key) || [];
      list.push(ep);
      topicEpisodes.set(key, list);
    }
  }

  let promotedCount = 0;
  for (const [, eps] of topicEpisodes.entries()) {
    if (eps.length < 2) continue;
    const topicName = eps[0].topics.find(t => normalizeSearchTerm(t).length >= 3) || 'Sujet récurrent';
    const existing = snapshot.longTerm.find(
      l => normalizeSearchTerm(l.subject) === normalizeSearchTerm(`Thème récurrent : ${topicName}`)
    );
    const summaries = eps
      .slice(0, 3)
      .map(e => `${e.occurredAt.slice(0, 10)}: ${e.summary}`)
      .join(' | ');
    await upsertLongTermMemoryLocal({
      id: existing?.id,
      profileKey,
      category: 'projet',
      subject: `Thème récurrent : ${topicName}`,
      content: `Abordé dans ${eps.length} discussions — ${summaries}`.slice(0, 700),
      importance: Math.min(5, Math.max(3, eps.length + 1)),
      confidence: 0.9,
      source: 'consolidation',
      sourceEpisodeId: eps[0].id,
      syncStatus: 'pending',
    });
    promotedCount += 1;
  }

  if (promotedCount > 0) {
    await syncLayeredMemoryWithSupabase(profileKey);
  }
  return { promotedCount };
}
