import crypto from 'crypto';

export type FeedbackRating = 'up' | 'down';
export type FeedbackStatus = 'new' | 'reviewed' | 'resolved';
export type FeedbackPlatform = 'web' | 'android';

export interface FeedbackRecord {
  id: string;
  rating: FeedbackRating;
  comment?: string;
  userPrompt: string;
  assistantResponse: string;
  messageId: string;
  platform: FeedbackPlatform;
  model?: string;
  status: FeedbackStatus;
  adminNote?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SupabaseFeedbackConfig {
  url: string;
  urlValid: boolean;
  publishableKey: string;
  secretKey: string;
}

export interface SupabaseFeedbackStatus {
  urlConfigured: boolean;
  publishableConfigured: boolean;
  secretConfigured: boolean;
  ready: boolean;
  tableReady: boolean;
  error?: string;
}

export const SUPABASE_FEEDBACKS_SQL = `-- Table des feedbacks utilisateurs XHYBRIS Nova
create table if not exists public.feedbacks (
  id text primary key,
  rating text not null check (rating in ('up', 'down')),
  comment text,
  user_prompt text not null default '',
  assistant_response text not null,
  message_id text not null,
  platform text not null check (platform in ('web', 'android')),
  model text,
  status text not null default 'new' check (status in ('new', 'reviewed', 'resolved')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);

alter table public.feedbacks add column if not exists comment text;
alter table public.feedbacks add column if not exists user_prompt text not null default '';
alter table public.feedbacks add column if not exists assistant_response text not null default '';
alter table public.feedbacks add column if not exists message_id text not null default '';
alter table public.feedbacks add column if not exists platform text not null default 'web';
alter table public.feedbacks add column if not exists model text;
alter table public.feedbacks add column if not exists status text not null default 'new';
alter table public.feedbacks add column if not exists admin_note text;
alter table public.feedbacks add column if not exists created_at timestamptz not null default now();
alter table public.feedbacks add column if not exists updated_at timestamptz;

create index if not exists feedbacks_created_at_idx
  on public.feedbacks (created_at desc);

alter table public.feedbacks enable row level security;

revoke all on public.feedbacks from anon, authenticated;
grant insert on public.feedbacks to anon, authenticated;

drop policy if exists "Public insert validated feedback" on public.feedbacks;
create policy "Public insert validated feedback"
  on public.feedbacks
  for insert
  to anon, authenticated
  with check (
    char_length(id) between 1 and 128
    and rating in ('up', 'down')
    and (comment is null or char_length(comment) <= 1000)
    and char_length(user_prompt) <= 800
    and char_length(assistant_response) between 1 and 2500
    and char_length(message_id) between 1 and 128
    and platform in ('web', 'android')
    and (model is null or char_length(model) <= 120)
    and status = 'new'
    and admin_note is null
  );`;

const VALID_FEEDBACK_ID_REGEX = /^[a-zA-Z0-9_.\-]{1,128}$/;

function isValidSupabaseBaseUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith('.supabase.co') || host.endsWith('.supabase.in');
  } catch {
    return false;
  }
}

export function getSupabaseConfig(): SupabaseFeedbackConfig {
  const rawUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const publishableKey = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const secretKey = (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();

  return {
    url: rawUrl,
    urlValid: isValidSupabaseBaseUrl(rawUrl),
    publishableKey,
    secretKey,
  };
}

function buildSupabaseHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: apiKey,
    Accept: 'application/json',
    ...extra,
  };
  // Les clés JWT historiques (eyJ...) nécessitent Authorization: Bearer ;
  // les nouvelles clés sb_publishable_ / sb_secret_ utilisent uniquement le header apikey.
  if (apiKey.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function sanitizeMessageId(raw: unknown): string {
  const cleaned = sanitizeText(raw, 128).replace(/[^a-zA-Z0-9_.\-]/g, '_');
  return cleaned || `msg_${Date.now()}`;
}

function mapSupabaseRow(row: any): FeedbackRecord {
  const statusRaw = row?.status;
  const status: FeedbackStatus =
    statusRaw === 'reviewed' || statusRaw === 'resolved' ? statusRaw : 'new';

  return {
    id: String(row?.id || ''),
    rating: row?.rating === 'down' ? 'down' : 'up',
    comment: typeof row?.comment === 'string' && row.comment ? row.comment : undefined,
    userPrompt:
      typeof row?.user_prompt === 'string'
        ? row.user_prompt
        : typeof row?.userPrompt === 'string'
        ? row.userPrompt
        : '',
    assistantResponse:
      typeof row?.assistant_response === 'string'
        ? row.assistant_response
        : typeof row?.assistantResponse === 'string'
        ? row.assistantResponse
        : '',
    messageId:
      typeof row?.message_id === 'string'
        ? row.message_id
        : typeof row?.messageId === 'string'
        ? row.messageId
        : String(row?.id || ''),
    platform: row?.platform === 'android' ? 'android' : 'web',
    model: typeof row?.model === 'string' && row.model ? row.model : undefined,
    status,
    adminNote:
      typeof row?.admin_note === 'string' && row.admin_note
        ? row.admin_note
        : typeof row?.adminNote === 'string' && row.adminNote
        ? row.adminNote
        : undefined,
    createdAt:
      typeof row?.created_at === 'string'
        ? row.created_at
        : typeof row?.createdAt === 'string'
        ? row.createdAt
        : new Date().toISOString(),
    updatedAt:
      typeof row?.updated_at === 'string'
        ? row.updated_at
        : typeof row?.updatedAt === 'string'
        ? row.updatedAt
        : undefined,
  };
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
        message: 'La table public.feedbacks n’existe pas encore dans Supabase. Exécute le script SQL de création dans Supabase → SQL Editor.',
      };
    }
    if (code === '42501') {
      return {
        code,
        message: 'Permissions Supabase insuffisantes (42501). Vérifie SUPABASE_SECRET_KEY ou exécute le script SQL RLS.',
      };
    }
    return { code, message: `${msg}${code ? ` (${code})` : ''}` };
  } catch {
    return { message: text.slice(0, 300) || `HTTP ${res.status}` };
  }
}

export async function checkSupabaseFeedbackStatus(): Promise<SupabaseFeedbackStatus> {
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
        ? 'SUPABASE_URL invalide (doit commencer par https://...supabase.co).'
        : 'SUPABASE_URL non configuré dans les variables d’environnement serveur.',
    };
  }

  if (!secretConfigured) {
    return {
      urlConfigured: true,
      publishableConfigured,
      secretConfigured: false,
      ready: false,
      tableReady: false,
      error: 'SUPABASE_SECRET_KEY manquante côté serveur (indispensable pour lire et gérer les feedbacks en mode admin).',
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${cfg.url}/rest/v1/feedbacks?select=id&limit=1`, {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg.secretKey),
      signal: controller.signal,
    });
    clearTimeout(timer);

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
  }
}

export async function insertFeedbackToSupabase(input: {
  rating: FeedbackRating;
  comment?: unknown;
  userPrompt?: unknown;
  assistantResponse?: unknown;
  messageId?: unknown;
  platform?: unknown;
  model?: unknown;
}): Promise<{ saved: boolean; id: string; error?: string }> {
  const feedbackId = `fb_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const cfg = getSupabaseConfig();

  if (!cfg.urlValid) {
    return { saved: false, id: feedbackId, error: 'SUPABASE_URL absent ou invalide.' };
  }

  const writeKey = cfg.secretKey || cfg.publishableKey;
  if (!writeKey) {
    return { saved: false, id: feedbackId, error: 'Aucune clé Supabase configurée côté serveur.' };
  }

  const comment = sanitizeText(input.comment, 1000);
  const userPrompt = sanitizeText(input.userPrompt, 800);
  const assistantResponse = sanitizeText(input.assistantResponse, 2500) || '(réponse vide)';
  const messageId = sanitizeMessageId(input.messageId);
  const platform: FeedbackPlatform = input.platform === 'android' ? 'android' : 'web';
  const model = sanitizeText(input.model, 120);

  const payload = {
    id: feedbackId,
    rating: input.rating,
    comment: comment || null,
    user_prompt: userPrompt,
    assistant_response: assistantResponse,
    message_id: messageId,
    platform,
    model: model || null,
    status: 'new' as FeedbackStatus,
    admin_note: null,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${cfg.url}/rest/v1/feedbacks`, {
      method: 'POST',
      headers: buildSupabaseHeaders(writeKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      }),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      const err = await parseSupabaseError(res);
      return { saved: false, id: feedbackId, error: err.message };
    }

    return { saved: true, id: feedbackId };
  } catch (err: any) {
    return {
      saved: false,
      id: feedbackId,
      error: err?.message || 'Erreur réseau Supabase.',
    };
  }
}

export async function listFeedbacksFromSupabase(limitCount = 200): Promise<FeedbackRecord[]> {
  const cfg = getSupabaseConfig();
  if (!cfg.urlValid) {
    throw new Error('SUPABASE_URL non configuré ou invalide.');
  }
  if (!cfg.secretKey) {
    throw new Error('SUPABASE_SECRET_KEY non configurée côté serveur.');
  }

  const safeLimit = Math.max(1, Math.min(500, Math.floor(limitCount) || 200));
  const params = new URLSearchParams({
    select:
      'id,rating,comment,user_prompt,assistant_response,message_id,platform,model,status,admin_note,created_at,updated_at',
    order: 'created_at.desc',
    limit: String(safeLimit),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/feedbacks?${params.toString()}`, {
      method: 'GET',
      headers: buildSupabaseHeaders(cfg.secretKey),
      signal: controller.signal,
    });
    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }
    const rows = await res.json();
    if (!Array.isArray(rows)) return [];
    return rows.map(mapSupabaseRow);
  } finally {
    clearTimeout(timer);
  }
}

export async function updateFeedbackInSupabase(
  feedbackId: string,
  updates: { status: FeedbackStatus; adminNote?: string }
): Promise<FeedbackRecord> {
  if (!VALID_FEEDBACK_ID_REGEX.test(feedbackId)) {
    throw new Error('Identifiant de feedback invalide.');
  }
  if (updates.status !== 'new' && updates.status !== 'reviewed' && updates.status !== 'resolved') {
    throw new Error('Statut invalide (new, reviewed ou resolved requis).');
  }

  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const cleanNote = sanitizeText(updates.adminNote, 1000);
  const params = new URLSearchParams({
    id: `eq.${feedbackId}`,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/feedbacks?${params.toString()}`, {
      method: 'PATCH',
      headers: buildSupabaseHeaders(cfg.secretKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      }),
      body: JSON.stringify({
        status: updates.status,
        admin_note: cleanNote || null,
        updated_at: new Date().toISOString(),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const err = await parseSupabaseError(res);
      throw new Error(err.message);
    }

    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error('Feedback introuvable.');
    }
    return mapSupabaseRow(rows[0]);
  } finally {
    clearTimeout(timer);
  }
}

export async function deleteFeedbackFromSupabase(feedbackId: string): Promise<void> {
  if (!VALID_FEEDBACK_ID_REGEX.test(feedbackId)) {
    throw new Error('Identifiant de feedback invalide.');
  }

  const cfg = getSupabaseConfig();
  if (!cfg.urlValid || !cfg.secretKey) {
    throw new Error('SUPABASE_URL ou SUPABASE_SECRET_KEY manquante côté serveur.');
  }

  const params = new URLSearchParams({
    id: `eq.${feedbackId}`,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${cfg.url}/rest/v1/feedbacks?${params.toString()}`, {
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
