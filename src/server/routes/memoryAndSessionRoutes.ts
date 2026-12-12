import fs from 'fs';
import type { Express, RequestHandler } from 'express';

type KaderbotEvent = Record<string, unknown>;
type KaderbotNote = Record<string, unknown>;

export interface MemoryAndSessionRouteDeps {
  requireAdmin: RequestHandler;
  createAdminSession: RequestHandler;
  destroyAdminSession: RequestHandler;
  memoryFile: string;
  notesFile: string;
  eventsFile: string;
  readStorageFile: () => any;
  readJsonArray: <T>(file: string) => T[];
}

export function registerMemoryAndSessionRoutes(app: Express, deps: MemoryAndSessionRouteDeps): void {
  const {
    requireAdmin,
    createAdminSession,
    destroyAdminSession,
    memoryFile,
    notesFile,
    eventsFile,
    readStorageFile,
    readJsonArray,
  } = deps;

  // 6. Memory Persistence (Load & Save to JSON disk file)
  app.get('/api/memory', requireAdmin, (_req, res) => {
    try {
      if (fs.existsSync(memoryFile)) {
        const data = JSON.parse(fs.readFileSync(memoryFile, 'utf-8'));
        return res.json(data);
      }
      return res.json({ memoire: {}, regles: {}, liens: {}, synonymes: {}, sessions: ['defaut'] });
    } catch (err: any) {
      console.error('Erreur lecture mémoire:', err);
      return res.status(500).json({ error: 'Erreur lecture stockage' });
    }
  });

  app.post('/api/memory/save', requireAdmin, (req, res) => {
    try {
      const { memoire, regles, liens, synonymes, sessions } = req.body;
      fs.writeFileSync(
        memoryFile,
        JSON.stringify({ memoire, regles, liens, synonymes, sessions, updatedAt: new Date().toISOString() }, null, 2),
        'utf-8'
      );
      return res.json({ success: true, savedAt: new Date().toISOString() });
    } catch (err: any) {
      console.error('Erreur sauvegarde mémoire:', err);
      return res.status(500).json({ error: 'Erreur écriture stockage' });
    }
  });

  // Ouverture et fermeture de session admin : vérifient ADMIN_TOKEN + ADMIN_AUTH_KEYWORD côté serveur.
  app.post('/api/admin/session', createAdminSession);
  app.post('/api/admin/logout', destroyAdminSession);

  // Endpoint de rechargement à chaud de la mémoire depuis le disque
  app.get('/api/memory/refresh', requireAdmin, (_req, res) => {
    try {
      const data = readStorageFile();
      return res.json({
        ok: true,
        refreshedAt: new Date().toISOString(),
        data,
      });
    } catch (err: any) {
      console.error('Erreur /api/memory/refresh:', err);
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get('/api/notes', requireAdmin, (_req, res) => {
    return res.json({ notes: readJsonArray<KaderbotNote>(notesFile) });
  });

  app.get('/api/calendar/events', requireAdmin, (_req, res) => {
    return res.json({ events: readJsonArray<KaderbotEvent>(eventsFile).slice(-500).reverse() });
  });
}
