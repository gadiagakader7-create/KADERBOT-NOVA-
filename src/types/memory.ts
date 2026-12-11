export type MemoryLayerName = 'working' | 'episodic' | 'long_term';

export type LongTermMemoryCategory =
  | 'profil'
  | 'preference'
  | 'projet'
  | 'connaissance'
  | 'regle'
  | 'relation';

export type LongTermMemorySource = 'auto' | 'outil' | 'manuel' | 'consolidation';

export type MemorySyncStatus = 'local' | 'synced' | 'pending';

export interface WorkingMemoryRecord {
  id: string;
  profileKey: string;
  threadId: string;
  activeGoal: string;
  activeEntities: string[];
  scratchpad: string[];
  recentTurnsCount: number;
  updatedAt: string;
  syncStatus?: MemorySyncStatus;
}

export interface EpisodicMemoryRecord {
  id: string;
  profileKey: string;
  threadId: string;
  threadTitle: string;
  summary: string;
  topics: string[];
  outcome?: string;
  importance: number; // 1..5
  messageCount: number;
  pinned?: boolean;
  archived?: boolean;
  occurredAt: string;
  updatedAt: string;
  syncStatus?: MemorySyncStatus;
}

export interface LongTermMemoryRecord {
  id: string;
  profileKey: string;
  category: LongTermMemoryCategory;
  subject: string;
  content: string;
  importance: number; // 1..5
  confidence: number; // 0..1
  reinforcements: number;
  source: LongTermMemorySource;
  sourceEpisodeIds?: string[];
  pinned?: boolean;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
  syncStatus?: MemorySyncStatus;
}

export interface LayeredMemorySnapshot {
  profileKey: string;
  working: WorkingMemoryRecord[];
  episodic: EpisodicMemoryRecord[];
  longTerm: LongTermMemoryRecord[];
  lastSyncedAt?: string;
}

export interface SupabaseMemoryStatus {
  urlConfigured: boolean;
  publishableConfigured: boolean;
  secretConfigured: boolean;
  ready: boolean;
  tablesReady: {
    working: boolean;
    episodic: boolean;
    longTerm: boolean;
  };
  error?: string;
}

export interface MemoryExtractionResult {
  working?: {
    activeGoal: string;
    activeEntities: string[];
    scratchpad: string[];
  };
  episodic?: {
    summary: string;
    topics: string[];
    outcome?: string;
    importance: number;
  };
  longTermFacts: Array<{
    action: 'upsert' | 'replace';
    replaceId?: string;
    category: LongTermMemoryCategory;
    subject: string;
    content: string;
    importance: number;
    confidence: number;
  }>;
  extractedBy: 'llm' | 'heuristic';
}
