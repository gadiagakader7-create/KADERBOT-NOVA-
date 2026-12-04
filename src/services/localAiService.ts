import { registerPlugin } from '@capacitor/core';

export interface LocalAiStatus {
  state: string;
  modelPath: string;
}

export interface LocalAiModelResult {
  loaded: boolean;
  path: string;
  size: number;
}

export interface LocalAiTestResult {
  text: string;
  provider: string;
  model: string;
}

interface XhybrisLocalAIPlugin {
  pickAndImportModel(): Promise<{ path: string; size: number }>;
  loadModel(options?: { path?: string }): Promise<LocalAiModelResult>;
  testModel(options?: { prompt?: string; maxTokens?: number }): Promise<LocalAiTestResult>;
  status(): Promise<LocalAiStatus>;
}

export const XhybrisLocalAI = registerPlugin<XhybrisLocalAIPlugin>('XhybrisLocalAI');
