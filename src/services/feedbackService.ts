import { Capacitor } from '@capacitor/core';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { resolveApiUrl } from './apiService';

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
  firestoreSaved: boolean;
  telegramSent: boolean;
  feedbackId: string;
}

const FEEDBACKS_COLLECTION = 'feedbacks';
const VOTES_STORAGE_KEY = 'kaderbot_feedback_votes';

function sanitizeMessageId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.\-]/g, '_')
    .slice(0, 128);
  return cleaned || `msg_${Date.now()}`;
}

function generateFeedbackId(): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 12);
  return `fb_${Date.now()}_${randomPart}`;
}

function formatFirestoreDate(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  if (value && typeof (value as any).toDate === 'function') {
    try {
      return (value as any).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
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
  const feedbackId = generateFeedbackId();
  const platform: FeedbackPlatform = Capacitor.isNativePlatform() ? 'android' : 'web';
  const cleanComment = (input.comment || '').trim().slice(0, 1000);
  const cleanPrompt = (input.userPrompt || '').trim().slice(0, 800);
  const cleanResponse = (input.assistantResponse || '').trim().slice(0, 2500) || '(réponse vide)';
  const cleanMessageId = sanitizeMessageId(input.messageId);
  const cleanModel = (input.model || '').trim().slice(0, 120);

  const docPayload: Record<string, unknown> = {
    rating: input.rating,
    userPrompt: cleanPrompt,
    assistantResponse: cleanResponse,
    messageId: cleanMessageId,
    platform,
    status: 'new',
    createdAt: serverTimestamp(),
  };

  if (cleanComment) {
    docPayload.comment = cleanComment;
  }
  if (cleanModel) {
    docPayload.model = cleanModel;
  }

  const firestorePromise = (async () => {
    const path = `${FEEDBACKS_COLLECTION}/${feedbackId}`;
    try {
      await setDoc(doc(db, FEEDBACKS_COLLECTION, feedbackId), docPayload);
      return true;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  })();

  const telegramPromise = (async () => {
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
      if (!res.ok) return false;
      const json = await res.json().catch(() => null);
      return Boolean(json?.telegramSent);
    } catch {
      return false;
    }
  })();

  const [fsRes, tgRes] = await Promise.allSettled([firestorePromise, telegramPromise]);
  const firestoreSaved = fsRes.status === 'fulfilled' && fsRes.value === true;
  const telegramSent = tgRes.status === 'fulfilled' && tgRes.value === true;

  if (fsRes.status === 'rejected') {
    console.warn('[FEEDBACK] Firestore write failed:', fsRes.reason);
  }

  return {
    ok: firestoreSaved || telegramSent,
    firestoreSaved,
    telegramSent,
    feedbackId,
  };
}

export function subscribeAdminFeedbacks(
  onData: (items: FeedbackRecord[]) => void,
  onError: (message: string) => void
): () => void {
  if (!auth.currentUser) {
    onData([]);
    return () => {};
  }

  const q = query(
    collection(db, FEEDBACKS_COLLECTION),
    orderBy('createdAt', 'desc'),
    limit(200)
  );

  return onSnapshot(
    q,
    snapshot => {
      const records: FeedbackRecord[] = snapshot.docs.map(d => {
        const data = d.data() || {};
        return {
          id: d.id,
          rating: data.rating === 'down' ? 'down' : 'up',
          comment: typeof data.comment === 'string' ? data.comment : undefined,
          userPrompt: typeof data.userPrompt === 'string' ? data.userPrompt : '',
          assistantResponse: typeof data.assistantResponse === 'string' ? data.assistantResponse : '',
          messageId: typeof data.messageId === 'string' ? data.messageId : d.id,
          platform: data.platform === 'android' ? 'android' : 'web',
          model: typeof data.model === 'string' ? data.model : undefined,
          status:
            data.status === 'reviewed' || data.status === 'resolved'
              ? data.status
              : 'new',
          adminNote: typeof data.adminNote === 'string' ? data.adminNote : undefined,
          createdAt: formatFirestoreDate(data.createdAt),
          updatedAt: data.updatedAt ? formatFirestoreDate(data.updatedAt) : undefined,
        };
      });
      onData(records);
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, FEEDBACKS_COLLECTION);
      } catch (wrappedErr: any) {
        onError(wrappedErr?.message || 'Accès Firestore refusé.');
      }
    }
  );
}

export async function updateFeedbackReview(
  feedbackId: string,
  updates: { status: FeedbackStatus; adminNote?: string }
): Promise<void> {
  const path = `${FEEDBACKS_COLLECTION}/${feedbackId}`;
  const cleanNote = (updates.adminNote || '').trim().slice(0, 1000);
  const payload: Record<string, unknown> = {
    status: updates.status,
    adminNote: cleanNote,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, FEEDBACKS_COLLECTION, feedbackId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFeedbackItem(feedbackId: string): Promise<void> {
  const path = `${FEEDBACKS_COLLECTION}/${feedbackId}`;
  try {
    await deleteDoc(doc(db, FEEDBACKS_COLLECTION, feedbackId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
