import { getSupabaseConfig } from '../../server/supabaseFeedback';

export const IDENTITY_SUPABASE_ROW_ID = 'xhybris_nova';

export const SUPABASE_IDENTITY_SQL = `-- Table d'identité officielle persistante XHYBRIS Nova
create table if not exists public.app_identity (
  id text primary key,
  content text not null,
  backup_content text,
  content_sha text not null,
  updated_at timestamptz not null default now(),
  updated_by text not null default 'admin'
);

alter table public.app_identity add column if not exists backup_content text;
alter table public.app_identity add column if not exists content_sha text not null default '';
alter table public.app_identity add column if not exists updated_at timestamptz not null default now();
alter table public.app_identity add column if not exists updated_by text not null default 'admin';

alter table public.app_identity enable row level security;

revoke all on public.app_identity from anon, authenticated;`;

export interface SupabaseIdentityStatus {
  urlConfigured: boolean;
  publishableConfigured: boolean;
  secretConfigured: boolean;
  ready: boolean;
  tableReady: boolean;
  error?: string;
}

export interface SupabaseIdentityRecord {
  id: string;
  content: string;
  backupContent?: string;
  contentSha: string;
  updatedAt: string;
  updatedBy: string;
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
        message: "La table public.app_identity n'existe pas encore dans Supabase. Exécute le script SQL dans Supabase → SQL Editor.",
      };
    }
    return { code, message: `${msg}${code ? ` (${code})` : ''}` };
  } catch {
    return { message: text.slice(0, 300) || `HTTP ${res.status}` };
  }
}

export async function checkSupabaseIdentityStatus(): Promise<SupabaseIdentityStatus> {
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
      tableReady: false,
      error: cfg.url
        ? 'SUPABASE_URL invalide côté serveur.'
        : 'SUPABASE_URL non configuré sur le serveur.',
    };
  }

  if (!secretConfigured) {
    return {
      urlConfigured: true,
      publishableConfigured,
      secretConfigured: false,
      ready: false,
      tableReady: false,
      error: 'SUPABASE_SECRET_KEY manquante côté serveur pour gérer l’identité.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/app_identity?select=id&limit=1`, {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg.secretKey),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      return {
        urlConfigured: true,
        publishableConfigured,
        secretConfigured: true,
        ready: false,
        tableReady: false,
        error: err.message,
      };
    }
    return {
      urlConfigured: true,
      publishableConfigured,
      secretConfigured: true,
      ready: true,
      tableReady: true,
    };
  } catch (err: any) {
    return {
      urlConfigured: true,
      publishableConfigured,
      secretConfigured: true,
      ready: false,
      tableReady: false,
      error: err?.message || 'Impossible de joindre Supabase.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchIdentityFromSupabase(
  rowId = IDENTITY_SUPABASE_ROW_ID
): Promise<{ tableReady: boolean; record: SupabaseIdentityRecord | null; error?: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    return {
      tableReady: false,
      record: null,
      error: !cfg.urlValid
        ? 'SUPABASE_URL non configuré ou invalide.'
        : 'SUPABASE_SECRET_KEY manquante côté serveur.',
    };
  }

  const params = new URLSearchParams({
    id: `eq.${rowId}`,
    select: 'id,content,backup_content,content_sha,updated_at,updated_by',
    limit: '1',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/app_identity?${params.toString()}`, {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg.secretKey),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      return { tableReady: false, record: null, error: err.message };
    }
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      return { tableReady: true, record: null };
    }
    const row = rows[0];
    return {
      tableReady: true,
      record: {
        id: String(row?.id || rowId),
        content: typeof row?.content === 'string' ? row.content : '',
        backupContent:
          typeof row?.backup_content === 'string' && row.backup_content ? row.backup_content : undefined,
        contentSha: typeof row?.content_sha === 'string' ? row.content_sha : '',
        updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
        updatedBy: typeof row?.updated_by === 'string' && row.updated_by ? row.updated_by : 'admin',
      },
    };
  } catch (err: any) {
    return {
      tableReady: false,
      record: null,
      error: err?.name === 'AbortError' ? "Délai d'attente Supabase dépassé." : err?.message || 'Erreur Supabase.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function upsertIdentityToSupabase(input: {
  id?: string;
  content: string;
  backupContent?: string;
  contentSha: string;
  updatedBy?: string;
}): Promise<SupabaseIdentityRecord> {
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const rowId = input.id || IDENTITY_SUPABASE_ROW_ID;
  const payload = {
    id: rowId,
    content: input.content,
    backup_content: input.backupContent || null,
    content_sha: input.contentSha,
    updated_at: new Date().toISOString(),
    updated_by: (input.updatedBy || 'admin').slice(0, 60),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/app_identity?on_conflict=id`, {
      method: 'POST',
      headers: buildSupabaseHeaders(cfg.secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=representation',
      }),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }
    const rows = await res.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    return {
      id: String(row?.id || rowId),
      content: typeof row?.content === 'string' ? row.content : input.content,
      backupContent:
        typeof row?.backup_content === 'string' && row.backup_content
          ? row.backup_content
          : input.backupContent,
      contentSha: typeof row?.content_sha === 'string' ? row.content_sha : input.contentSha,
      updatedAt: typeof row?.updated_at === 'string' ? row.updated_at : payload.updated_at,
      updatedBy: typeof row?.updated_by === 'string' ? row.updated_by : payload.updated_by,
    };
  } finally {
    clearTimeout(timer);
  }
}
