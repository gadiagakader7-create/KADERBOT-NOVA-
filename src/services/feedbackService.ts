import { Capacitor } from '@capacitor/core';
import { apiService, resolveApiUrl } from './apiService';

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

export interface SubmitFeedbackInput {
  rating: FeedbackRating;
  comment?: string;
  userPrompt: string;
  assistantResponse: string;
  messageId: string;
  model?: string;
}

export interface SubmitFeedbackResult {
  ok: boolean;
  supabaseSaved: boolean;
  telegramSent: boolean;
  feedbackId: string;
}

export interface AdminFeedbackStatus {
  configured: boolean;
  chatCount: number;
  telegram: {
    configured: boolean;
    chatCount: number;
  };
  supabase: {
    urlConfigured: boolean;
    publishableConfigured: boolean;
    secretConfigured: boolean;
    ready: boolean;
    tableReady: boolean;
    error?: string;
  };
  setupSql: string;
}

const VOTES_STORAGE_KEY = 'kaderbot_feedback_votes';

function sanitizeMessageId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-]/g, '_')
    .slice(0, 128);
  return cleaned || `msg_${Date.now()}`;
}

export function loadLocalFeedbackVotes(): Record<string, FeedbackRating> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VOTES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const clean: Record<string, FeedbackRating> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'up' || v === 'down') clean[k] = v;
    }
    return clean;
  } catch {
    return {};
  }
}

export function saveLocalFeedbackVote(messageId: string, rating: FeedbackRating): void {
  if (typeof window === 'undefined') return;
  try {
    const current = loadLocalFeedbackVotes();
    current[messageId] = rating;
    const entries = Object.entries(current).slice(-250);
    window.localStorage.setItem(VOTES_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

export async function submitUserFeedback(input: SubmitFeedbackInput): Promise<SubmitFeedbackResult> {
  const platform: FeedbackPlatform = Capacitor.isNativePlatform() ? 'android' : 'web';
  const cleanComment = (input.comment || '').trim().slice(0, 1000);
  const cleanPrompt = (input.userPrompt || '').trim().slice(0, 800);
  const cleanResponse = (input.assistantResponse || '').trim().slice(0, 2500) || '(réponse vide)';
  const cleanMessageId = sanitizeMessageId(input.messageId);
  const cleanModel = (input.model || '').trim().slice(0, 120);

  try {
    const res = await fetch(resolveApiUrl('/api/feedback'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rating: input.rating,
        comment: cleanComment || undefined,
        userPrompt: cleanPrompt,
        assistantResponse: cleanResponse,
        messageId: cleanMessageId,
        platform,
        model: cleanModel || undefined,
      }),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return {
        ok: false,
        supabaseSaved: false,
        telegramSent: false,
        feedbackId: `fb_${Date.now()}`,
      };
    }

    return {
      ok: Boolean(json?.ok),
      supabaseSaved: Boolean(json?.supabaseSaved),
      telegramSent: Boolean(json?.telegramSent),
      feedbackId: typeof json?.feedbackId === 'string' ? json.feedbackId : `fb_${Date.now()}`,
    };
  } catch {
    return {
      ok: false,
      supabaseSaved: false,
      telegramSent: false,
      feedbackId: `fb_${Date.now()}`,
    };
  }
}

export async function fetchAdminFeedbackStatus(): Promise<AdminFeedbackStatus> {
  return apiService.getAdminFeedbackStatus();
}

export async function fetchAdminFeedbacks(limit = 200): Promise<FeedbackRecord[]> {
  const rows = await apiService.getAdminFeedbacks(limit);
  return rows.map((row: any): FeedbackRecord => ({
    id: String(row?.id || ''),
    rating: row?.rating === 'down' ? 'down' : 'up',
    comment: typeof row?.comment === 'string' && row.comment ? row.comment : undefined,
    userPrompt: typeof row?.userPrompt === 'string' ? row.userPrompt : '',
    assistantResponse: typeof row?.assistantResponse === 'string' ? row.assistantResponse : '',
    messageId: typeof row?.messageId === 'string' ? row.messageId : String(row?.id || ''),
    platform: row?.platform === 'android' ? 'android' : 'web',
    model: typeof row?.model === 'string' && row.model ? row.model : undefined,
    status:
      row?.status === 'reviewed' || row?.status === 'resolved'
        ? row.status
        : 'new',
    adminNote: typeof row?.adminNote === 'string' && row.adminNote ? row.adminNote : undefined,
    createdAt: typeof row?.createdAt === 'string' ? row.createdAt : new Date().toISOString(),
    updatedAt: typeof row?.updatedAt === 'string' ? row.updatedAt : undefined,
  }));
}

export async function updateFeedbackReview(
  feedbackId: string,
  updates: { status: FeedbackStatus; adminNote?: string }
): Promise<FeedbackRecord> {
  return apiService.updateAdminFeedback(feedbackId, updates);
}

export async function deleteFeedbackItem(feedbackId: string): Promise<void> {
  return apiService.deleteAdminFeedback(feedbackId);
}
