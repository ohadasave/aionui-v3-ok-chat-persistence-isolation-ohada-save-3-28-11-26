export type WorkflowType = 'n8n' | 'n8n-multi-workflow';

export type ClientStatus = 'autorise' | 'bloque' | 'suspendu' | 'en_attente';
export type RegistrationMode = 'cas1' | 'cas2';

export interface SaasSoftwareInfo {
  id: string;
  name: string;
}

export interface EvaluatedSoftwareSecurity {
  softwareId: string;
  softwareName: string;
  hasSubscription: boolean;
  debutAbonnement: string;
  finAbonnement: string;
  clientApiKey: string;
  apiKeyFormatValid: boolean;
  apiKeyConform: boolean;
  periodValid: boolean;
  daysRemaining: number;
  nodeUnlocked: boolean;
  isActive: boolean;
}

export interface ClientSubscriptionRow {
  no: number;
  id: string;
  softwareId: string;
  softwareName: string;
  debutAbonnement: string;
  finAbonnement: string;
  clientApiKey: string;
  apiKeyConform: boolean;
  periodValid: boolean;
  daysRemaining: number;
  isActive: boolean;
}

export interface AdminClientSubscriptionRow extends ClientSubscriptionRow {
  apiKey: string;
}

export interface AdminClientRecord {
  no: number;
  id: string;
  username: string;
  nom: string;
  prenom: string;
  email: string;
  status: ClientStatus;
  createdAt: number;
  subscriptions: AdminClientSubscriptionRow[];
}

export interface User {
  id: string;
  username: string;
  nom?: string;
  prenom?: string;
  email?: string;
  role: 'admin' | 'user';
  status?: ClientStatus;
  clientApiKeys?: Record<string, string>;
  subscriptionsView?: ClientSubscriptionRow[];
  softwareAccess?: Record<string, EvaluatedSoftwareSecurity>;
  registrationMode?: RegistrationMode;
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
