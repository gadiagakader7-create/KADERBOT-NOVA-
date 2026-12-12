import { LinksStore, MemoryStore, RulesStore, SynonymsStore } from '../../types/kaderbot';
import type {
  EpisodicMemoryRecord,
  LongTermMemoryRecord,
  SupabaseMemoryStatus,
  WorkingMemoryRecord,
} from '../../types/memory';
import { adminFetch } from './apiClient';

export interface IdentitySectionDto {
  number: number;
  title: string;
  fullHeading: string;
  content: string;
}

export interface IdentitySnapshotDto {
  ok?: boolean;
  content: string;
  sections: IdentitySectionDto[];
  hasBackup: boolean;
  journal: string;
  lastLoadedAt: string;
  persistence: {
    primaryPath: string;
    mirrorPath: string;
    mirrorActive: boolean;
    supabase: {
      configured: boolean;
      tableReady: boolean;
      inSync: boolean;
      localSha?: string;
      remoteSha?: string;
      lastCheckedAt?: string;
      lastSyncedAt?: string;
      setupSql: string;
      error?: string;
    };
  };
}

export const adminMemoryApi = {
  async loadMemoryFromServer(): Promise<{
    memoire: MemoryStore;
    regles: RulesStore;
    liens: LinksStore;
    synonymes: SynonymsStore;
    sessions: string[];
  }> {
    const res = await adminFetch('/api/memory');
    if (!res.ok) throw new Error('Impossible de charger la mémoire distante');
    return await res.json();
  },

  async saveMemoryToServer(data: {
    memoire: MemoryStore;
    regles: RulesStore;
    liens: LinksStore;
    synonymes: SynonymsStore;
    sessions: string[];
  }): Promise<{ success: boolean; savedAt: string }> {
    const res = await adminFetch('/api/memory/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Erreur sauvegarde sur serveur');
    return await res.json();
  },

  async refreshMemory(): Promise<{ ok: boolean; data: any; refreshedAt: string }> {
    const res = await adminFetch('/api/memory/refresh');
    if (!res.ok) throw new Error('Impossible de rafraîchir la mémoire');
    return await res.json();
  },

  async getAdminIdentity(): Promise<IdentitySnapshotDto> {
    const res = await adminFetch('/api/admin/identity');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de charger l'identité (${res.status}).`);
    }
    return data;
  },

  async saveAdminIdentity(content: string): Promise<IdentitySnapshotDto> {
    const res = await adminFetch('/api/admin/identity', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible d'enregistrer l'identité (${res.status}).`);
    }
    return data;
  },

  async syncAdminIdentity(): Promise<IdentitySnapshotDto> {
    const res = await adminFetch('/api/admin/identity/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de synchroniser avec Supabase (${res.status}).`);
    }
    return data;
  },

  async restoreAdminIdentity(): Promise<IdentitySnapshotDto> {
    const res = await adminFetch('/api/admin/identity/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de restaurer l'identité (${res.status}).`);
    }
    return data;
  },

  async getAdminLayeredMemory(profileKey = '*'): Promise<{
    supabaseReady: boolean;
    supabase: SupabaseMemoryStatus;
    setupSql: string;
    working: WorkingMemoryRecord[];
    episodic: EpisodicMemoryRecord[];
    longTerm: LongTermMemoryRecord[];
    fetchedAt?: string;
  }> {
    const res = await adminFetch(
      `/api/admin/memory/all?profileKey=${encodeURIComponent(profileKey)}`
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de charger la mémoire (${res.status}).`);
    }
    return {
      supabaseReady: Boolean(data?.supabaseReady),
      supabase: data?.supabase,
      setupSql: typeof data?.setupSql === 'string' ? data.setupSql : '',
      working: Array.isArray(data?.working) ? data.working : [],
      episodic: Array.isArray(data?.episodic) ? data.episodic : [],
      longTerm: Array.isArray(data?.longTerm) ? data.longTerm : [],
      fetchedAt: typeof data?.fetchedAt === 'string' ? data.fetchedAt : undefined,
    };
  },

  async saveAdminLongTermMemory(record: Partial<LongTermMemoryRecord>): Promise<LongTermMemoryRecord> {
    const res = await adminFetch('/api/admin/memory/long-term', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible d'enregistrer ce souvenir (${res.status}).`);
    }
    return data.item as LongTermMemoryRecord;
  },

  async deleteAdminLongTermMemory(id: string): Promise<void> {
    const res = await adminFetch(`/api/admin/memory/long-term/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de supprimer ce souvenir (${res.status}).`);
    }
  },

  async saveAdminEpisodicMemory(record: Partial<EpisodicMemoryRecord>): Promise<EpisodicMemoryRecord> {
    const res = await adminFetch('/api/admin/memory/episodic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible d'enregistrer cet épisode (${res.status}).`);
    }
    return data.item as EpisodicMemoryRecord;
  },

  async deleteAdminEpisodicMemory(id: string): Promise<void> {
    const res = await adminFetch(`/api/admin/memory/episodic/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de supprimer cet épisode (${res.status}).`);
    }
  },

  async deleteAdminWorkingMemory(id: string): Promise<void> {
    const res = await adminFetch(`/api/admin/memory/working/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Impossible de supprimer cette mémoire de travail (${res.status}).`);
    }
  },
};
