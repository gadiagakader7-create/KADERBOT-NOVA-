import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import {
  checkSupabaseMemoryStatus,
  deleteMemoryRecordFromSupabase,
  fetchAllLayeredMemoryFromSupabase,
  normalizeProfileKey,
  sanitizeMemoryId,
  SUPABASE_MEMORY_SQL,
  upsertEpisodicMemoriesToSupabase,
  upsertLongTermMemoriesToSupabase,
  upsertWorkingMemoriesToSupabase,
} from './supabaseMemory';
import { extractLayeredMemoryWithLLM } from './memoryExtractor';
import { createAgentRateLimiter } from './middleware';
import type {
  EpisodicMemoryRecord,
  LongTermMemoryRecord,
  WorkingMemoryRecord,
} from '../types/memory';

export interface MemoryRoutesDeps {
  requireAdmin: RequestHandler;
}

function createStrictAdmin403Guard(requireAdmin: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    let blocked = false;
    const originalStatus = res.status.bind(res);
    const originalJson = res.json.bind(res);

    res.status = ((code: number) => {
      if (code === 401) {
        blocked = true;
        return originalStatus(403);
      }
      if (code === 503) {
        blocked = true;
        return originalStatus(503);
      }
      return originalStatus(code);
    }) as Response['status'];

    res.json = ((body: any) => {
      if (blocked) {
        return originalJson({
          error: body?.error || 'Accès refusé (403) : authentification administrateur requise.',
          ...(body?.code ? { code: body.code } : {}),
        });
      }
      return originalJson(body);
    }) as Response['json'];

    requireAdmin(req, res, (err?: any) => {
      res.status = originalStatus;
      res.json = originalJson;
      if (err) return next(err);
      if (!blocked) return next();
    });
  };
}

export function registerMemoryRoutes(app: Express, deps: MemoryRoutesDeps): void {
  const adminGuard = createStrictAdmin403Guard(deps.requireAdmin);
  const checkSyncRateLimit = createAgentRateLimiter(60 * 1000, 30);
  const checkExtractRateLimit = createAgentRateLimiter(60 * 1000, 20);

  // === ROUTES PUBLIQUES DE SYNCHRONISATION / EXTRACTION (Multi-appareils Web + Android APK) ===
  app.get('/api/memory/layered/sync', async (req, res) => {
    if (!checkSyncRateLimit(req)) {
      return res.status(429).json({ error: 'Trop de synchronisations mémoire, réessayez dans une minute.' });
    }

    try {
      const status = await checkSupabaseMemoryStatus();
      if (!status.ready) {
        return res.json({
          ok: false,
          supabaseReady: false,
          reason: status.error || 'Supabase mémoire non initialisé.',
          working: [],
          episodic: [],
          longTerm: [],
        });
      }

      const profileKey = normalizeProfileKey(req.query.profileKey);
      const data = await fetchAllLayeredMemoryFromSupabase({ profileKey });
      return res.json({
        ok: true,
        supabaseReady: true,
        profileKey,
        ...data,
        syncedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erreur lecture mémoire Supabase.' });
    }
  });

  app.post('/api/memory/layered/sync', async (req, res) => {
    if (!checkSyncRateLimit(req)) {
      return res.status(429).json({ error: 'Trop de synchronisations mémoire, réessayez dans une minute.' });
    }

    try {
      const status = await checkSupabaseMemoryStatus();
      if (!status.ready) {
        return res.json({
          ok: false,
          supabaseReady: false,
          reason: status.error || 'Supabase mémoire non initialisé.',
        });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const profileKey = normalizeProfileKey(body.profileKey);

      const working = Array.isArray(body.working)
        ? (body.working as WorkingMemoryRecord[]).map(w => ({ ...w, profileKey }))
        : [];
      const episodic = Array.isArray(body.episodic)
        ? (body.episodic as EpisodicMemoryRecord[]).map(e => ({ ...e, profileKey }))
        : [];
      const longTerm = Array.isArray(body.longTerm)
        ? (body.longTerm as LongTermMemoryRecord[]).map(l => ({ ...l, profileKey }))
        : [];

      const deleted = body.deleted && typeof body.deleted === 'object' ? body.deleted : {};
      const delWorking: string[] = Array.isArray(deleted.working) ? deleted.working.slice(0, 30) : [];
      const delEpisodic: string[] = Array.isArray(deleted.episodic) ? deleted.episodic.slice(0, 50) : [];
      const delLongTerm: string[] = Array.isArray(deleted.longTerm) ? deleted.longTerm.slice(0, 50) : [];

      await Promise.all([
        ...delWorking.map(id =>
          deleteMemoryRecordFromSupabase('memory_working', String(id), profileKey).catch(() => {})
        ),
        ...delEpisodic.map(id =>
          deleteMemoryRecordFromSupabase('memory_episodic', String(id), profileKey).catch(() => {})
        ),
        ...delLongTerm.map(id =>
          deleteMemoryRecordFromSupabase('memory_long_term', String(id), profileKey).catch(() => {})
        ),
      ]);

      await Promise.all([
        upsertWorkingMemoriesToSupabase(working),
        upsertEpisodicMemoriesToSupabase(episodic),
        upsertLongTermMemoriesToSupabase(longTerm),
      ]);

      const merged = await fetchAllLayeredMemoryFromSupabase({ profileKey });
      return res.json({
        ok: true,
        supabaseReady: true,
        profileKey,
        ...merged,
        syncedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erreur synchronisation mémoire Supabase.' });
    }
  });

  app.post('/api/memory/layered/extract', async (req, res) => {
    if (!checkExtractRateLimit(req)) {
      return res.status(429).json({ error: 'Trop d’extractions mémoire simultanées.' });
    }

    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const userPrompt = typeof body.userPrompt === 'string' ? body.userPrompt : '';
      const assistantResponse = typeof body.assistantResponse === 'string' ? body.assistantResponse : '';
      const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : 'default';
      if (!userPrompt.trim() || !assistantResponse.trim()) {
        return res.status(400).json({ error: 'userPrompt et assistantResponse requis.' });
      }

      const extraction = await extractLayeredMemoryWithLLM({
        userPrompt,
        assistantResponse,
        threadId,
        threadTitle: typeof body.threadTitle === 'string' ? body.threadTitle : undefined,
        recentHistory: Array.isArray(body.recentHistory) ? body.recentHistory : [],
        existingLongTerm: Array.isArray(body.existingLongTerm) ? body.existingLongTerm : [],
        existingWorking: body.existingWorking && typeof body.existingWorking === 'object' ? body.existingWorking : undefined,
      });

      return res.json({ ok: true, extraction });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erreur extraction mémoire.' });
    }
  });

  // === ROUTES ADMIN STRICTEMENT PROTÉGÉES (Écran « Mémoire » Admin uniquement) ===
  app.get('/api/admin/memory/status', adminGuard, async (_req, res) => {
    try {
      const supabase = await checkSupabaseMemoryStatus();
      return res.json({
        ok: true,
        supabase,
        setupSql: SUPABASE_MEMORY_SQL,
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erreur statut mémoire Supabase.' });
    }
  });

  app.get('/api/admin/memory/all', adminGuard, async (req, res) => {
    try {
      const status = await checkSupabaseMemoryStatus();
      if (!status.ready) {
        return res.json({
          ok: true,
          supabaseReady: false,
          supabase: status,
          setupSql: SUPABASE_MEMORY_SQL,
          working: [],
          episodic: [],
          longTerm: [],
        });
      }

      const rawProfile = typeof req.query.profileKey === 'string' ? req.query.profileKey.trim() : '';
      const data = await fetchAllLayeredMemoryFromSupabase(
        rawProfile && rawProfile !== '*'
          ? { profileKey: rawProfile }
          : { includeAllProfiles: true }
      );

      return res.json({
        ok: true,
        supabaseReady: true,
        supabase: status,
        setupSql: SUPABASE_MEMORY_SQL,
        ...data,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Erreur lecture mémoire admin.' });
    }
  });

  app.post('/api/admin/memory/long-term', adminGuard, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const now = new Date().toISOString();
      const record: LongTermMemoryRecord = {
        id: sanitizeMemoryId(body.id, 'ltm'),
        profileKey: normalizeProfileKey(body.profileKey),
        category: body.category || 'connaissance',
        subject: String(body.subject || '').trim(),
        content: String(body.content || '').trim(),
        importance: Number(body.importance) || 4,
        confidence: Number(body.confidence) || 1,
        reinforcements: Math.max(1, Number(body.reinforcements) || 1),
        source: body.source || 'manuel',
        sourceEpisodeIds: Array.isArray(body.sourceEpisodeIds) ? body.sourceEpisodeIds : [],
        pinned: Boolean(body.pinned),
        createdAt: typeof body.createdAt === 'string' && body.createdAt ? body.createdAt : now,
        updatedAt: now,
        lastAccessedAt: now,
      };
      if (!record.subject || !record.content) {
        return res.status(400).json({ error: 'Sujet et contenu requis.' });
      }
      const saved = await upsertLongTermMemoriesToSupabase([record]);
      return res.json({ ok: true, item: saved[0] || record });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Impossible d’enregistrer ce souvenir long terme.' });
    }
  });

  app.delete('/api/admin/memory/long-term/:id', adminGuard, async (req, res) => {
    try {
      await deleteMemoryRecordFromSupabase('memory_long_term', String(req.params.id || '').trim());
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Impossible de supprimer ce souvenir long terme.' });
    }
  });

  app.post('/api/admin/memory/episodic', adminGuard, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const now = new Date().toISOString();
      const record: EpisodicMemoryRecord = {
        id: sanitizeMemoryId(body.id, 'ep'),
        profileKey: normalizeProfileKey(body.profileKey),
        threadId: String(body.threadId || 'manual').trim(),
        threadTitle: String(body.threadTitle || 'Épisode').trim(),
        summary: String(body.summary || '').trim(),
        topics: Array.isArray(body.topics) ? body.topics : [],
        outcome: typeof body.outcome === 'string' ? body.outcome : undefined,
        importance: Number(body.importance) || 3,
        messageCount: Math.max(0, Number(body.messageCount) || 0),
        pinned: Boolean(body.pinned),
        archived: Boolean(body.archived),
        occurredAt: typeof body.occurredAt === 'string' && body.occurredAt ? body.occurredAt : now,
        updatedAt: now,
      };
      if (!record.summary) {
        return res.status(400).json({ error: 'Résumé requis pour l’épisode.' });
      }
      const saved = await upsertEpisodicMemoriesToSupabase([record]);
      return res.json({ ok: true, item: saved[0] || record });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Impossible d’enregistrer cet épisode.' });
    }
  });

  app.delete('/api/admin/memory/episodic/:id', adminGuard, async (req, res) => {
    try {
      await deleteMemoryRecordFromSupabase('memory_episodic', String(req.params.id || '').trim());
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Impossible de supprimer cet épisode.' });
    }
  });

  app.delete('/api/admin/memory/working/:id', adminGuard, async (req, res) => {
    try {
      await deleteMemoryRecordFromSupabase('memory_working', String(req.params.id || '').trim());
      return res.json({ ok: true });
    } catch (err: any) {
      return res.status(400).json({ error: err?.message || 'Impossible de supprimer cette mémoire de travail.' });
    }
  });
}
