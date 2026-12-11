import type {
  EpisodicMemoryRecord,
  LongTermMemoryCategory,
  LongTermMemoryRecord,
  LongTermMemorySource,
  SupabaseMemoryStatus,
  WorkingMemoryRecord,
} from '../types/memory';
import { getSupabaseConfig } from './supabaseFeedback';

export const SUPABASE_MEMORY_SQL = `-- Tables de la mémoire cognitive à 3 couches XHYBRIS Nova
create table if not exists public.memory_working (
  id text primary key,
  profile_key text not null default 'default',
  thread_id text not null,
  active_goal text not null default '',
  active_entities jsonb not null default '[]'::jsonb,
  scratchpad jsonb not null default '[]'::jsonb,
  recent_turns_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists memory_working_profile_updated_idx
  on public.memory_working (profile_key, updated_at desc);

create table if not exists public.memory_episodic (
  id text primary key,
  profile_key text not null default 'default',
  thread_id text not null,
  thread_title text not null default '',
  summary text not null,
  topics jsonb not null default '[]'::jsonb,
  outcome text,
  importance integer not null default 3 check (importance between 1 and 5),
  message_count integer not null default 0,
  pinned boolean not null default false,
  archived boolean not null default false,
  occurred_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists memory_episodic_profile_occurred_idx
  on public.memory_episodic (profile_key, occurred_at desc);

create table if not exists public.memory_long_term (
  id text primary key,
  profile_key text not null default 'default',
  category text not null default 'connaissance'
    check (category in ('profil', 'preference', 'projet', 'connaissance', 'regle', 'relation')),
  subject text not null,
  content text not null,
  importance integer not null default 3 check (importance between 1 and 5),
  confidence double precision not null default 0.85,
  reinforcements integer not null default 1,
  source text not null default 'auto',
  source_episode_ids jsonb not null default '[]'::jsonb,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now()
);

create index if not exists memory_long_term_profile_importance_idx
  on public.memory_long_term (profile_key, importance desc, updated_at desc);

alter table public.memory_working enable row level security;
alter table public.memory_episodic enable row level security;
alter table public.memory_long_term enable row level security;

revoke all on public.memory_working from anon, authenticated;
revoke all on public.memory_episodic from anon, authenticated;
revoke all on public.memory_long_term from anon, authenticated;`;

const VALID_ID_REGEX = /^[a-zA-Z0-9_.:-]{1,160}$/;
const VALID_PROFILE_REGEX = /^[a-zA-Z0-9_.-]{1,64}$/;
const VALID_CATEGORIES = new Set<LongTermMemoryCategory>([
  'profil',
  'preference',
  'projet',
  'connaissance',
  'regle',
  'relation',
]);
const VALID_SOURCES = new Set<LongTermMemorySource>(['auto', 'outil', 'manuel', 'consolidation']);

export function normalizeProfileKey(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/[^a-zA-Z0-9_.-]/g, '_') : '';
  return cleaned && VALID_PROFILE_REGEX.test(cleaned) ? cleaned : 'default';
}

export function sanitizeMemoryId(raw: unknown, prefix = 'mem'): string {
  const cleaned = typeof raw === 'string'
    ? raw.trim().replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 160)
    : '';
  return cleaned && VALID_ID_REGEX.test(cleaned)
    ? cleaned
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function sanitizeStringList(val: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    const clean = sanitizeText(item, maxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function clampImportance(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 3;
  return Math.max(1, Math.min(5, Math.round(num)));
}

function clampConfidence(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0.85;
  return Math.max(0.1, Math.min(1, Number(num.toFixed(2))));
}

function buildSupabaseHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: apiKey,
    Accept: 'application/json',
    ...extra,
  };
  if (apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

async function parseSupabaseError(res: Response): Promise<{ code?: string; message: string }> {
  const text = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(text);
    const code = typeof parsed?.code === 'string' ? parsed.code : undefined;
    const msg =
      typeof parsed?.message === 'string'
        ? parsed.message
        : typeof parsed?.hint === 'string'
        ? parsed.hint
        : `HTTP ${res.status}`;
    if (code === 'PGRST205' || code === '42P01') {
      return {
        code,
        message: 'Tables mémoire manquantes dans Supabase. Exécute le script SQL dans Supabase → SQL Editor.',
      };
    }
    return { code, message: `${msg}${code ? ` (${code})` : ''}` };
  } catch {
    return { message: text.slice(0, 300) || `HTTP ${res.status}` };
  }
}

async function checkTableExists(url: string, secretKey: string, table: string): Promise<{ ok: boolean; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${url}/rest/v1/${table}?select=id&limit=1`, {
      method: 'GET',
      headers: buildSupabaseHeaders(secretKey),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      return { ok: false, error: err.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || `Impossible de vérifier ${table}` };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkSupabaseMemoryStatus(): Promise<SupabaseMemoryStatus> {
  const cfg = getSupabaseConfig();
  const urlConfigured = cfg.urlValid;
  const publishableConfigured = Boolean(cfg.publishableKey);
  const secretConfigured = Boolean(cfg.secretKey);

  if (!urlConfigured) {
    return {
      urlConfigured: false,
      publishableConfigured,
      secretConfigured,
      ready: false,
      tablesReady: { working: false, episodic: false, longTerm: false },
      error: 'SUPABASE_URL manquant ou invalide côté serveur.',
    };
  }

  if (!secretConfigured) {
    return {
      urlConfigured: true,
      publishableConfigured,
      secretConfigured: false,
      ready: false,
      tablesReady: { working: false, episodic: false, longTerm: false },
      error: 'SUPABASE_SECRET_KEY manquante côté serveur pour synchroniser la mémoire.',
    };
  }

  const [workingRes, episodicRes, longTermRes] = await Promise.all([
    checkTableExists(cfg.url, cfg.secretKey, 'memory_working'),
    checkTableExists(cfg.url, cfg.secretKey, 'memory_episodic'),
    checkTableExists(cfg.url, cfg.secretKey, 'memory_long_term'),
  ]);

  const tablesReady = {
    working: workingRes.ok,
    episodic: episodicRes.ok,
    longTerm: longTermRes.ok,
  };
  const allReady = tablesReady.working && tablesReady.episodic && tablesReady.longTerm;
  const firstError = workingRes.error || episodicRes.error || longTermRes.error;

  return {
    urlConfigured: true,
    publishableConfigured,
    secretConfigured: true,
    ready: allReady,
    tablesReady,
    error: allReady ? undefined : firstError,
  };
}

function mapWorkingRow(row: any): WorkingMemoryRecord {
  return {
    id: String(row?.id || ''),
    profileKey: normalizeProfileKey(row?.profile_key),
    threadId: String(row?.thread_id || ''),
    activeGoal: typeof row?.active_goal === 'string' ? row.active_goal : '',
    activeEntities: sanitizeStringList(row?.active_entities, 16, 80),
    scratchpad: sanitizeStringList(row?.scratchpad, 12, 240),
    recentTurnsCount: Math.max(0, Number(row?.recent_turns_count) || 0),
    updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    syncStatus: 'synced',
  };
}

function mapEpisodicRow(row: any): EpisodicMemoryRecord {
  return {
    id: String(row?.id || ''),
    profileKey: normalizeProfileKey(row?.profile_key),
    threadId: String(row?.thread_id || ''),
    threadTitle: typeof row?.thread_title === 'string' ? row.thread_title : '',
    summary: typeof row?.summary === 'string' ? row.summary : '',
    topics: sanitizeStringList(row?.topics, 12, 60),
    outcome: typeof row?.outcome === 'string' && row.outcome ? row.outcome : undefined,
    importance: clampImportance(row?.importance),
    messageCount: Math.max(0, Number(row?.message_count) || 0),
    pinned: Boolean(row?.pinned),
    archived: Boolean(row?.archived),
    occurredAt: typeof row?.occurred_at === 'string' ? row.occurred_at : new Date().toISOString(),
    updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    syncStatus: 'synced',
  };
}

function mapLongTermRow(row: any): LongTermMemoryRecord {
  const categoryRaw = row?.category;
  const category: LongTermMemoryCategory = VALID_CATEGORIES.has(categoryRaw)
    ? categoryRaw
    : 'connaissance';
  const sourceRaw = row?.source;
  const source: LongTermMemorySource = VALID_SOURCES.has(sourceRaw) ? sourceRaw : 'auto';

  return {
    id: String(row?.id || ''),
    profileKey: normalizeProfileKey(row?.profile_key),
    category,
    subject: typeof row?.subject === 'string' ? row.subject : '',
    content: typeof row?.content === 'string' ? row.content : '',
    importance: clampImportance(row?.importance),
    confidence: clampConfidence(row?.confidence),
    reinforcements: Math.max(1, Math.round(Number(row?.reinforcements) || 1)),
    source,
    sourceEpisodeIds: sanitizeStringList(row?.source_episode_ids, 20, 120),
    pinned: Boolean(row?.pinned),
    createdAt: typeof row?.created_at === 'string' ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    lastAccessedAt: typeof row?.last_accessed_at === 'string' ? row.last_accessed_at : new Date().toISOString(),
    syncStatus: 'synced',
  };
}

export async function fetchAllLayeredMemoryFromSupabase(options?: {
  profileKey?: string;
  includeAllProfiles?: boolean;
}): Promise<{
  working: WorkingMemoryRecord[];
  episodic: EpisodicMemoryRecord[];
  longTerm: LongTermMemoryRecord[];
}> {
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const profileFilter = options?.includeAllProfiles
    ? null
    : normalizeProfileKey(options?.profileKey);

  const buildQuery = (table: string, order: string, limit: number) => {
    const params = new URLSearchParams({
      select: '*',
      order,
      limit: String(limit),
    });
    if (profileFilter) {
      params.set('profile_key', `eq.${profileFilter}`);
    }
    return `${cfg.url}/rest/v1/${table}?${params.toString()}`;
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const [wRes, eRes, lRes] = await Promise.all([
      fetch(buildQuery('memory_working', 'updated_at.desc', 100), {
        headers: buildSupabaseHeaders(cfg.secretKey),
        signal: controller.signal,
      }),
      fetch(buildQuery('memory_episodic', 'occurred_at.desc', 250), {
        headers: buildSupabaseHeaders(cfg.secretKey),
        signal: controller.signal,
      }),
      fetch(buildQuery('memory_long_term', 'importance.desc,updated_at.desc', 400), {
        headers: buildSupabaseHeaders(cfg.secretKey),
        signal: controller.signal,
      }),
    ]);

    for (const r of [wRes, eRes, lRes]) {
      if (!r.ok) {
        const err = await parseSupabaseError(r);
        throw new Error(err.message);
      }
    }

    const [wRows, eRows, lRows] = await Promise.all([wRes.json(), eRes.json(), lRes.json()]);
    return {
      working: Array.isArray(wRows) ? wRows.map(mapWorkingRow) : [],
      episodic: Array.isArray(eRows) ? eRows.map(mapEpisodicRow) : [],
      longTerm: Array.isArray(lRows) ? lRows.map(mapLongTermRow) : [],
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function upsertWorkingMemoriesToSupabase(
  records: WorkingMemoryRecord[]
): Promise<WorkingMemoryRecord[]> {
  if (!records.length) return [];
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const payloads = records.slice(0, 50).map(rec => {
    const profileKey = normalizeProfileKey(rec.profileKey);
    const threadId = sanitizeText(rec.threadId, 120) || 'default';
    return {
      id: sanitizeMemoryId(rec.id || `${profileKey}::${threadId}`, 'wrk'),
      profile_key: profileKey,
      thread_id: threadId,
      active_goal: sanitizeText(rec.activeGoal, 400),
      active_entities: sanitizeStringList(rec.activeEntities, 16, 80),
      scratchpad: sanitizeStringList(rec.scratchpad, 12, 240),
      recent_turns_count: Math.max(0, Math.round(Number(rec.recentTurnsCount) || 0)),
      updated_at: rec.updatedAt || new Date().toISOString(),
    };
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/memory_working?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      }),
      body: JSON.stringify(payloads),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows.map(mapWorkingRow) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function upsertEpisodicMemoriesToSupabase(
  records: EpisodicMemoryRecord[]
): Promise<EpisodicMemoryRecord[]> {
  if (!records.length) return [];
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const payloads = records
    .slice(0, 100)
    .map(rec => {
      const summary = sanitizeText(rec.summary, 1500);
      if (!summary) return null;
      return {
        id: sanitizeMemoryId(rec.id, 'ep'),
        profile_key: normalizeProfileKey(rec.profileKey),
        thread_id: sanitizeText(rec.threadId, 120) || 'default',
        thread_title: sanitizeText(rec.threadTitle, 200),
        summary,
        topics: sanitizeStringList(rec.topics, 12, 60),
        outcome: sanitizeText(rec.outcome, 500) || null,
        importance: clampImportance(rec.importance),
        message_count: Math.max(0, Math.round(Number(rec.messageCount) || 0)),
        pinned: Boolean(rec.pinned),
        archived: Boolean(rec.archived),
        occurred_at: rec.occurredAt || new Date().toISOString(),
        updated_at: rec.updatedAt || new Date().toISOString(),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (!payloads.length) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/memory_episodic?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      }),
      body: JSON.stringify(payloads),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows.map(mapEpisodicRow) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function upsertLongTermMemoriesToSupabase(
  records: LongTermMemoryRecord[]
): Promise<LongTermMemoryRecord[]> {
  if (!records.length) return [];
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const payloads = records
    .slice(0, 150)
    .map(rec => {
      const subject = sanitizeText(rec.subject, 160);
      const content = sanitizeText(rec.content, 2000);
      if (!subject || !content) return null;
      const category = VALID_CATEGORIES.has(rec.category) ? rec.category : 'connaissance';
      const source = VALID_SOURCES.has(rec.source) ? rec.source : 'auto';
      return {
        id: sanitizeMemoryId(rec.id, 'ltm'),
        profile_key: normalizeProfileKey(rec.profileKey),
        category,
        subject,
        content,
        importance: clampImportance(rec.importance),
        confidence: clampConfidence(rec.confidence),
        reinforcements: Math.max(1, Math.round(Number(rec.reinforcements) || 1)),
        source,
        source_episode_ids: sanitizeStringList(rec.sourceEpisodeIds, 20, 120),
        pinned: Boolean(rec.pinned),
        created_at: rec.createdAt || new Date().toISOString(),
        updated_at: rec.updatedAt || new Date().toISOString(),
        last_accessed_at: rec.lastAccessedAt || new Date().toISOString(),
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (!payloads.length) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/memory_long_term?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      }),
      body: JSON.stringify(payloads),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }
    const rows = await res.json();
    return Array.isArray(rows) ? rows.map(mapLongTermRow) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteMemoryRecordFromSupabase(
  table: 'memory_working' | 'memory_episodic' | 'memory_long_term',
  id: string,
  profileKey?: string
): Promise<void> {
  if (!VALID_ID_REGEX.test(id)) {
    throw new Error('Identifiant mémoire invalide.');
  }
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const params = new URLSearchParams({ id: `eq.${id}` });
  if (profileKey) {
    params.set('profile_key', `eq.${normalizeProfileKey(profileKey)}`);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/${table}?${params.toString()}`, {
      method: 'DELETE',
      headers: buildSupabaseHeaders(cfg.secretKey),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }
  } finally {
    clearTimeout(timer);
  }
}
