import React from 'react';
import {
  Brain,
  Scale,
  Wrench,
  FolderTree,
  Code2,
  Settings,
  Terminal,
  Lock,
  Fingerprint,
  MessageSquare,
  Layers,
} from 'lucide-react';
import type { AdminMenuItem } from './ChatTab';

export type AppTabId =
  | 'chat'
  | 'graph'
  | 'rules'
  | 'tools'
  | 'sessions'
  | 'workspace'
  | 'library'
  | 'identity'
  | 'feedbacks'
  | 'memory';

interface BuildAdminMenuItemsParams {
  isAdmin: boolean;
  isIdentityOutOfSync: boolean;
  closeDrawer: () => void;
  setActiveTab: (tab: AppTabId) => void;
  openSettingsModal: () => void;
  openActionsModal: () => void;
  lockAdmin: () => void;
}

export function buildAdminMenuItems({
  isAdmin,
  isIdentityOutOfSync,
  closeDrawer,
  setActiveTab,
  openSettingsModal,
  openActionsModal,
  lockAdmin,
}: BuildAdminMenuItemsParams): AdminMenuItem[] {
  if (!isAdmin) return [];

  return [
    {
      id: 'graph',
      label: 'Cerveau & Graphe',
      icon: <Brain className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('graph');
      },
    },
    {
      id: 'rules',
      label: 'Règles & Inférence',
      icon: <Scale className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('rules');
      },
    },
    {
      id: 'tools',
      label: 'Atelier Texte',
      icon: <Wrench className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('tools');
      },
    },
    {
      id: 'sessions',
      label: 'Sessions & Pydroid',
      icon: <FolderTree className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('sessions');
      },
    },
    {
      id: 'workspace',
      label: 'Atelier Code',
      icon: <Code2 className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('workspace');
      },
    },
    {
      id: 'identity',
      label: 'Identité',
      icon: <Fingerprint className="w-4 h-4" />,
      badgeDot: isIdentityOutOfSync,
      badgeTitle: 'Modification non synchronisée avec Supabase',
      onClick: () => {
        closeDrawer();
        setActiveTab('identity');
      },
    },
    {
      id: 'memory',
      label: 'Mémoire',
      icon: <Layers className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('memory');
      },
    },
    {
      id: 'feedbacks',
      label: 'Feedbacks',
      icon: <MessageSquare className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        setActiveTab('feedbacks');
      },
    },
    {
      id: 'settings',
      label: 'Paramètres',
      icon: <Settings className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        openSettingsModal();
      },
    },
    {
      id: 'actions',
      label: 'Actions',
      icon: <Terminal className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        openActionsModal();
      },
    },
    {
      id: 'lock',
      label: 'Verrouiller',
      icon: <Lock className="w-4 h-4" />,
      onClick: () => {
        closeDrawer();
        lockAdmin();
      },
    },
  ];
}
