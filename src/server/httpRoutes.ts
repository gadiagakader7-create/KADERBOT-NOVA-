import type { Express, RequestHandler } from 'express';
import type { PendingAgentAction } from '../types/agent';
import type { ModelRouterDeps } from '../domains/action/server';
import { registerProviderTestRoutes } from './routes/providerTestRoutes';
import { registerChatAndToolsRoutes } from './routes/chatAndToolsRoutes';
import { registerAgentRoutes } from './routes/agentRoutes';
import { registerMemoryAndSessionRoutes } from './routes/memoryAndSessionRoutes';
import { registerExportRoutes } from './routes/exportRoutes';

export interface HttpRouteDependencies {
  callGeminiWithFallback: (...args: any[]) => Promise<{ text: string; model: string }>;
  callGroqWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  callOpenRouterWithFallback: (...args: any[]) => Promise<{ text: string; actualModel: string }>;
  resolveGroqModel: (model: string) => string;
  resolveOpenRouterModel: (model: string) => string;
  defaultSystemPrompt: string;
  agentSystemPrompt: string;
  requireAdmin: RequestHandler;
  createAdminSession: RequestHandler;
  destroyAdminSession: RequestHandler;
  checkAgentRateLimit: (req: any) => boolean;
  checkTtsRateLimit?: (req: any) => boolean;
  classifyIntentWithRouter: (...args: any[]) => Promise<'CHAT' | 'AGENT'>;
  runAgentLoop: (...args: any[]) => Promise<any>;
  modelRouterDeps: ModelRouterDeps;
  memoryFile: string;
  notesFile: string;
  actionLogFile: string;
  eventsFile: string;
  projectRoot: string;
  readStorageFile: () => any;
  readJsonArray: <T>(file: string) => T[];
  appendActionLog: (...args: any[]) => void;
  pendingAgentActions: Map<string, PendingAgentAction>;
  toolImplementations: Record<string, (args: any) => Promise<string>>;
  validateToolArguments: (tool: string, args: Record<string, unknown>) => string | null;
}

export function registerHttpRoutes(app: Express, deps: HttpRouteDependencies): void {
  registerProviderTestRoutes(app, deps);
  registerChatAndToolsRoutes(app, deps);
  registerAgentRoutes(app, deps);
  registerMemoryAndSessionRoutes(app, deps);
  registerExportRoutes(app, deps);
}
