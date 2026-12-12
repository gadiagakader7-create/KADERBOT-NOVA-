import { adminMemoryApi } from './api/adminMemoryApi';
import { adminWorkspaceApi } from './api/adminWorkspaceApi';
import { chatAgentApi } from './api/chatAgentApi';

export {
  resolveApiUrl,
  AdminSessionError,
  getAdminHeaders,
  activateAdminSession,
  clearAdminSession,
  hasAdminSession,
  onAdminSessionInvalidated,
} from './api/apiClient';

export type {
  ChatApiParams,
  AutoSpeakDirective,
  ChatApiResponse,
  AgentApiResponse,
  AgentActionDecisionResponse,
} from './api/chatAgentApi';

export {
  sendAgentMessageStream,
  decideAgentAction,
  sendAgentMessage,
} from './api/chatAgentApi';

export type {
  IdentitySectionDto,
  IdentitySnapshotDto,
} from './api/adminMemoryApi';

export type { AdminLoginResult } from './api/adminWorkspaceApi';

export const apiService = {
  ...adminWorkspaceApi,
  ...chatAgentApi,
  ...adminMemoryApi,
};
