export type WorkflowType = 'n8n' | 'n8n-multi-workflow';

export interface User {
  id: string;
  username: string;
  role: 'admin' | 'user';
}

export interface Conversation {
  id: string;
  userId: string;
  name: string;
  type: WorkflowType;
  createdAt: number;
  updatedAt: number;
}

export interface ConsoEntry {
  fullContent?: string;
  simpleContent?: string;
  updatedAt?: number;
}

export interface MessageMetadata extends Record<string, unknown> {
  format?: string;
  endpoint?: string;
  error?: string;
  consoData?: Record<string, ConsoEntry>;
}

export interface Message {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: MessageMetadata;
  createdAt: number;
}

export interface ClaraverseSyncAPI {
  getCurrentSessionId: () => string;
  getSavedConsolidation: (table: HTMLTableElement) => ConsoEntry | null;
  saveConsolidation: (table: HTMLTableElement, payload: { fullContent?: string; simpleContent?: string }) => void;
  forceSaveTable: (table: HTMLTableElement) => void;
  saveAllTables: () => void;
}

declare global {
  interface Window {
    claraverseSyncAPI?: ClaraverseSyncAPI;
  }
}
