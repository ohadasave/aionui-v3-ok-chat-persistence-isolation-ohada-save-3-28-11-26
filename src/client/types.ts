export type ClientStatus = 'autorise' | 'bloque' | 'suspendu' | 'en_attente';
export type RegistrationMode = 'cas1' | 'cas2';
export type WorkflowType = 'n8n' | 'n8n-multi-workflow';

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

export interface ClientSubscriptionView {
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

export interface ClientUser {
  id: string;
  username: string;
  nom: string;
  prenom: string;
  email: string;
  role: 'admin' | 'user';
  status: ClientStatus;
  clientApiKeys: Record<string, string>;
  subscriptionsView: ClientSubscriptionView[];
  softwareAccess: Record<string, EvaluatedSoftwareSecurity>;
  registrationMode: RegistrationMode;
}

export interface StoredConversation {
  id: string;
  userId: string;
  name: string;
  type: WorkflowType;
  createdAt: number;
  updatedAt: number;
}

export interface ConsoSavedData {
  fullContent?: string;
  simpleContent?: string;
  updatedAt?: number;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: Record<string, unknown> & {
    format?: string;
    endpoint?: string;
    caseName?: string;
    routeKey?: string;
    error?: string;
    method?: string;
    sampleSize?: number | null;
    interval?: number | null;
    fixedRecords?: number[] | null;
    monetaryColumn?: string | null;
    consoData?: Record<string, ConsoSavedData>;
  };
  createdAt: number;
}

export interface AdminSubscriptionItem extends ClientSubscriptionView {
  apiKey: string;
}

export interface AdminClientEntry {
  no: number;
  id: string;
  username: string;
  nom: string;
  prenom: string;
  email: string;
  status: ClientStatus;
  createdAt: number;
  subscriptions: AdminSubscriptionItem[];
}

export interface AdminOverviewResponse {
  success: boolean;
  registrationMode: RegistrationMode;
  softwares: SaasSoftwareInfo[];
  clients: AdminClientEntry[];
}
