import { LinksStore, MemoryStore, RulesStore } from '../../types/kaderbot';
import {
  adminFetch,
  clearAdminSession,
  getActiveAdminSessionId,
  getAdminHeaders,
  getStoredAdminToken,
  resolveApiUrl,
} from './apiClient';

export interface AdminLoginResult {
  ok: boolean;
  status: number;
  sessionId?: string;
  code?: string;
  error?: string;
}

export const adminWorkspaceApi = {
  async loginAdminSession(params: { keyword: string; token?: string }): Promise<AdminLoginResult> {
    const effectiveToken = (params.token !== undefined ? params.token : getStoredAdminToken()).trim();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (effectiveToken) {
      headers['X-Admin-Token'] = effectiveToken;
    }

    try {
      const res = await fetch(resolveApiUrl('/api/admin/session'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ keyword: params.keyword }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok && typeof data?.sessionId === 'string' && data.sessionId.trim()) {
        return {
          ok: true,
          status: res.status,
          sessionId: data.sessionId.trim(),
        };
      }

      return {
        ok: false,
        status: res.status,
        code: typeof data?.code === 'string' ? data.code : undefined,
        error: typeof data?.error === 'string' ? data.error : `Erreur HTTP ${res.status}`,
      };
    } catch {
      return {
        ok: false,
        status: 0,
        code: 'NETWORK_ERROR',
        error: 'Connexion au serveur impossible.',
      };
    }
  },

  async logoutAdminSession(sessionIdOverride?: string | null, tokenOverride?: string): Promise<void> {
    const sid = sessionIdOverride !== undefined ? sessionIdOverride : getActiveAdminSessionId();
    clearAdminSession();
    if (!sid) return;

    try {
      await fetch(resolveApiUrl('/api/admin/logout'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAdminHeaders(tokenOverride, sid),
        },
        body: JSON.stringify({ sessionId: sid }),
      });
    } catch {}
  },

  async downloadPydroidScript(data: {
    memoire: MemoryStore;
    regles: RulesStore;
    liens: LinksStore;
    groqApiKey?: string;
    groqModel?: string;
    mode?: 'auto' | 'console' | 'gui';
  }): Promise<Blob> {
    const res = await adminFetch('/api/export-pydroid', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Erreur téléchargement script Pydroid 3');
    return await res.blob();
  },

  async downloadProjectZip(): Promise<Blob> {
    const res = await adminFetch('/api/export-project-zip', {
      method: 'GET',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || 'Erreur lors du téléchargement du projet ZIP');
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new Error('Archive ZIP vide reçue du serveur.');
    }
    return blob;
  },

  async downloadAdminArtifactZip(): Promise<Blob> {
    const res = await adminFetch('/api/admin/artifacts/zip', {
      method: 'GET',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || "Erreur lors du téléchargement de l'archive ZIP.");
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new Error('Archive ZIP vide reçue du serveur.');
    }
    return blob;
  },

  async downloadAdminArtifactMarkdown(): Promise<Blob> {
    const res = await adminFetch('/api/admin/artifacts/markdown', {
      method: 'GET',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || 'Erreur lors du téléchargement du Markdown complet.');
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new Error('Document Markdown vide reçu du serveur.');
    }
    return blob;
  },

  async downloadAdminReadme(): Promise<Blob> {
    const res = await adminFetch('/api/admin/readme', {
      method: 'GET',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || 'Erreur lors du téléchargement du README.md.');
    }
    const blob = await res.blob();
    if (!blob || blob.size === 0) {
      throw new Error('Fichier README.md vide reçu du serveur.');
    }
    return blob;
  },

  async getAdminWorkspace(): Promise<{
    generated: Array<{ path: string; content: string; size: number; updatedAt: string }>;
    patches: any[];
    tests: any[];
  }> {
    const res = await adminFetch('/api/admin/workspace');
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: `Erreur HTTP ${res.status}` }));
      throw new Error(err.error || `Erreur HTTP ${res.status}`);
    }
    return await res.json();
  },

  async saveAdminWorkspaceFile(filePath: string, content: string): Promise<{ ok: boolean; file: { path: string } }> {
    const res = await adminFetch('/api/admin/workspace/file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath, content }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erreur enregistrement script.');
    return data;
  },

  async deleteAdminWorkspaceFile(filePath: string): Promise<void> {
    const res = await adminFetch('/api/admin/workspace/file', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Erreur suppression.');
    }
  },

  async logAdminWorkspaceTest(payload: Record<string, unknown>): Promise<void> {
    const res = await adminFetch('/api/admin/workspace/test-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Erreur enregistrement du test.');
    }
  },

  async executeAdminCode(payload: {
    language: 'python' | 'javascript';
    code: string;
    isTest?: boolean;
    label?: string;
  }): Promise<{ success: boolean; durationMs: number; stdout?: string; stderr?: string; error?: string }> {
    const res = await adminFetch('/api/admin/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Erreur exécution sandbox.');
    return result;
  },

  async getAdminSourceFile(targetPath: string): Promise<{ path: string; content: string }> {
    const res = await adminFetch(`/api/admin/source-file?path=${encodeURIComponent(targetPath)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Lecture impossible.');
    return data;
  },

  async proposeAdminPatch(targetPath: string, newContent: string): Promise<{ patchId: string; status: string }> {
    const res = await adminFetch('/api/admin/self-modify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetPath, newContent }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Échec création patch.');
    return data;
  },

  async validateAdminPatch(patchId: string): Promise<{ ok: boolean; message?: string }> {
    const res = await adminFetch('/api/admin/validate-patch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patchId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Impossible de valider le patch.');
    return data;
  },

  async rejectAdminPatch(patchId: string): Promise<{ ok: boolean }> {
    const res = await adminFetch('/api/admin/reject-patch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patchId }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Impossible de rejeter le patch.');
    return data;
  },

  async getAdminFeedbackStatus(): Promise<{
    configured: boolean;
    chatCount: number;
    telegram: { configured: boolean; chatCount: number };
    supabase: {
      urlConfigured: boolean;
      publishableConfigured: boolean;
      secretConfigured: boolean;
      ready: boolean;
      tableReady: boolean;
      error?: string;
    };
    setupSql: string;
  }> {
    const res = await adminFetch('/api/admin/feedback-status');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de vérifier le statut des feedbacks (${res.status}).`);
    }
    const configured = Boolean(data?.telegram?.configured ?? data?.configured);
    const chatCount =
      typeof data?.telegram?.chatCount === 'number'
        ? data.telegram.chatCount
        : typeof data?.chatCount === 'number'
        ? data.chatCount
        : 0;

    return {
      configured,
      chatCount,
      telegram: { configured, chatCount },
      supabase: {
        urlConfigured: Boolean(data?.supabase?.urlConfigured),
        publishableConfigured: Boolean(data?.supabase?.publishableConfigured),
        secretConfigured: Boolean(data?.supabase?.secretConfigured),
        ready: Boolean(data?.supabase?.ready),
        tableReady: Boolean(data?.supabase?.tableReady),
        error: typeof data?.supabase?.error === 'string' ? data.supabase.error : undefined,
      },
      setupSql: typeof data?.setupSql === 'string' ? data.setupSql : '',
    };
  },

  async getAdminFeedbacks(limit = 200): Promise<any[]> {
    const res = await adminFetch(`/api/admin/feedbacks?limit=${encodeURIComponent(String(limit))}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de charger les feedbacks (${res.status}).`);
    }
    return Array.isArray(data?.items) ? data.items : [];
  },

  async updateAdminFeedback(
    feedbackId: string,
    updates: { status: 'new' | 'reviewed' | 'resolved'; adminNote?: string }
  ): Promise<any> {
    const res = await adminFetch(`/api/admin/feedbacks/${encodeURIComponent(feedbackId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de mettre à jour le feedback (${res.status}).`);
    }
    return data?.item;
  },

  async deleteAdminFeedback(feedbackId: string): Promise<void> {
    const res = await adminFetch(`/api/admin/feedbacks/${encodeURIComponent(feedbackId)}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de supprimer le feedback (${res.status}).`);
    }
  },
};
