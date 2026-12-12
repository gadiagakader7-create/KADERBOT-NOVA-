import path from 'path';
import fs from 'fs';
import JSZip from 'jszip';
import type { Express, RequestHandler } from 'express';
import { buildPydroidScript } from './pydroidTemplate';

export interface ExportRouteDeps {
  requireAdmin: RequestHandler;
  resolveGroqModel: (model: string) => string;
  projectRoot: string;
}

export function registerExportRoutes(app: Express, deps: ExportRouteDeps): void {
  const { requireAdmin, resolveGroqModel, projectRoot } = deps;

  // Route de téléchargement de l’archive ZIP complète du projet web
  app.get('/api/export-project-zip', requireAdmin, async (_req, res) => {
    try {
      const zip = new JSZip();
      const excludedDirs = new Set(['node_modules', '.git', '.aistudio', 'data', 'workspace']);
      const excludedFiles = new Set(['.env', '.env.local', '.env.production', '.DS_Store']);

      const addDirectoryToZip = (dirPath: string, relativeBase = '') => {
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            if (excludedDirs.has(entry.name)) continue;
            const nextDir = path.join(dirPath, entry.name);
            const nextRel = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
            addDirectoryToZip(nextDir, nextRel);
          } else if (entry.isFile()) {
            if (excludedFiles.has(entry.name)) continue;
            if (entry.name.startsWith('.env.') && entry.name !== '.env.example') continue;
            const fullPath = path.join(dirPath, entry.name);
            const relPath = relativeBase ? `${relativeBase}/${entry.name}` : entry.name;
            zip.file(relPath, fs.readFileSync(fullPath));
          }
        }
      };

      addDirectoryToZip(projectRoot);

      const zipBuffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="kaderbot-projet-web-complet.zip"');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.setHeader('Cache-Control', 'no-store');
      return res.send(zipBuffer);
    } catch (err) {
      console.error('Erreur export zip:', err);
      return res.status(500).json({ error: 'Erreur lors de la génération ou du téléchargement du zip' });
    }
  });

  // 7. Python Pydroid 3 Export Script (Multi-mode: Console & Tkinter)
  app.post('/api/export-pydroid', requireAdmin, (req, res) => {
    try {
      const {
        memoire = {},
        regles = {},
        liens = {},
        synonymes = {},
        groqApiKey = '',
        groqModel = 'openai/gpt-oss-120b',
        mode = 'auto', // 'auto' | 'console' | 'gui'
      } = req.body;
      const resolvedModel = resolveGroqModel(groqModel);

      // Encode memory and rules safely in Base64 so Python json.loads NEVER fails on null, true, false or quotes
      const b64Memoire = Buffer.from(JSON.stringify(memoire)).toString('base64');
      const b64Regles = Buffer.from(JSON.stringify(regles)).toString('base64');
      const b64Liens = Buffer.from(JSON.stringify(liens)).toString('base64');
      const b64Synonymes = Buffer.from(JSON.stringify(synonymes)).toString('base64');

      const defaultTargetMode = mode === 'console' ? 'CONSOLE' : mode === 'gui' ? 'GUI' : 'AUTO';
      const pythonScript = buildPydroidScript({
        b64Memoire,
        b64Regles,
        b64Liens,
        b64Synonymes,
        groqApiKey,
        resolvedModel,
        defaultTargetMode,
      });

      const filename =
        mode === 'console'
          ? 'xhybris_nova_pydroid_terminal.py'
          : mode === 'gui'
          ? 'xhybris_nova_pydroid_tkinter.py'
          : 'xhybris_nova_pydroid.py';

      res.setHeader('Content-Type', 'text/x-python');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.send(pythonScript);
    } catch (err: any) {
      console.error('Erreur export pydroid:', err);
      return res.status(500).json({ error: err.message });
    }
  });
}
