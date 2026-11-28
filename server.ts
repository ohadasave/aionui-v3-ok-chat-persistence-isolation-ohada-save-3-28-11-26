import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getStore } from '@netlify/blobs';
import { registerMissionStepImportExportRoutes } from './server/missionStepRoutes';

const CURRENT_FILENAME = typeof __filename !== 'undefined' ? __filename : import.meta.url ? fileURLToPath(import.meta.url) : path.join(process.cwd(), 'server.ts');
const CURRENT_DIRNAME = path.dirname(CURRENT_FILENAME);

function normalizeN8nBaseUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://2dl3ntnj.rpcld.co/webhook';
  return trimmed.endsWith('/webhook') ? trimmed : `${trimmed}/webhook`;
}

const runtimeEnv: Record<string, string | undefined> = process.env;
const PORT = Number(runtimeEnv.PORT || 3000);
const HOST = '0.0.0.0';
const JWT_SECRET = (runtimeEnv['JWT_SECRET'] || '').trim() || 'e-audit-secret-production-2026';
const N8N_BASE_URL = normalizeN8nBaseUrl(runtimeEnv['N8N_BASE_URL'] || 'https://2dl3ntnj.rpcld.co/webhook');
const N8N_MULTI_ENDPOINT = (runtimeEnv['N8N_MULTI_WORKFLOW_ENDPOINT'] || '').trim() || 'https://providerbridge.netlify.app/api/providers/n8n/processor';
const N8N_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes (300 000 ms)
const ADMIN_PORTAL_PASSCODE = (runtimeEnv['ADMIN_PORTAL_PASSCODE'] || '1234').trim();
const IS_SERVERLESS_RUNTIME = Boolean(runtimeEnv.AWS_LAMBDA_FUNCTION_NAME || (globalThis as Record<string, unknown>).__EAUDIT_SERVERLESS__);
const DATA_FILE = IS_SERVERLESS_RUNTIME ? '/tmp/.eaudit-store.json' : path.join(CURRENT_DIRNAME, '.eaudit-store.json');

// ---------------------------------------------------------------------------
// Types & Persistent Store (Local JSON / Netlify Blobs in serverless)
// ---------------------------------------------------------------------------

export type ClientStatus = 'autorise' | 'bloque' | 'suspendu' | 'en_attente';
export type RegistrationMode = 'cas1' | 'cas2';

export interface SaasSoftwareInfo {
  id: string;
  name: string;
}

export const SAAS_SOFTWARES: SaasSoftwareInfo[] = [
  { id: 'e-audit-pro', name: 'E-audit pro' },
  { id: 'e-revision', name: 'E-revision' },
  { id: 'e-audit-plan', name: 'E-audit plan' },
  { id: 'e-cartographie', name: 'E-cartographie' },
  { id: 'e-controle', name: 'E-contrôle' },
  { id: 'e-data-analyst', name: 'E-Data analyst' },
  { id: 'e-cia-exam-part1', name: 'E-CIA exam part 1' },
  { id: 'e-cia-exam-part2', name: 'E-CIA exam part 2' },
  { id: 'e-cia-exam-part3', name: 'E-CIA exam part 3' },
  { id: 'e-syscohada-revise', name: 'E-Syscohada révisé' },
  { id: 'bibliotheque', name: 'Bibliothèque' },
];

export const API_KEY_REGEX = /^[A-Z]{4}-\d{4}$/;

export interface SoftwareSubscription {
  id: string;
  softwareId: string;
  softwareName: string;
  debutAbonnement: string;
  finAbonnement: string;
  apiKey: string;
}

export interface StoredUser {
  id: string;
  username: string;
  nom?: string;
  prenom?: string;
  email?: string;
  passwordHash: string;
  role: 'admin' | 'user';
  status?: ClientStatus;
  subscriptions?: SoftwareSubscription[];
  clientApiKeys?: Record<string, string>;
  createdAt: number;
}

export type WorkflowType = 'n8n' | 'n8n-multi-workflow';

export interface StoredConversation {
  id: string;
  userId: string;
  name: string;
  type: WorkflowType;
  createdAt: number;
  updatedAt: number;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  metadata?: Record<string, unknown>;
  createdAt: number;
}

interface StoreData {
  users: StoredUser[];
  conversations: StoredConversation[];
  messages: StoredMessage[];
  settings?: {
    registrationMode: RegistrationMode;
  };
}

interface AuthRequest extends Request {
  user?: {
    id: string;
    username: string;
    role: 'admin' | 'user';
  };
}

const store: StoreData = {
  users: [],
  conversations: [],
  messages: [],
  settings: {
    registrationMode: 'cas1',
  },
};

let storeLoadedOnce = false;

function getRegistrationMode(): RegistrationMode {
  return store.settings?.registrationMode === 'cas2' ? 'cas2' : 'cas1';
}

function getUserStatus(user: StoredUser): ClientStatus {
  if (user.role === 'admin') return 'autorise';
  if (user.status === 'bloque' || user.status === 'suspendu' || user.status === 'en_attente' || user.status === 'autorise') {
    return user.status;
  }
  return 'autorise';
}

function normalizeApiKey(raw?: string): string {
  return (raw || '').trim().toUpperCase();
}

function generateApiKey(): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let alpha = '';
  for (let i = 0; i < 4; i++) {
    alpha += letters[Math.floor(Math.random() * letters.length)];
  }
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${alpha}-${num}`;
}

function parseDateBoundsMs(dateStr: string, endOfDay: boolean): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return Number.NaN;
  const iso = `${dateStr}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`;
  return Date.parse(iso);
}

interface EvaluatedSoftwareSecurity {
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

function evaluateSoftwareSecurity(user: StoredUser, softwareId: string): EvaluatedSoftwareSecurity {
  const softwareInfo = SAAS_SOFTWARES.find((s) => s.id === softwareId);
  const softwareName = softwareInfo?.name || softwareId;
  const sub = (user.subscriptions || []).find((s) => s.softwareId === softwareId);
  const clientApiKey = normalizeApiKey(user.clientApiKeys?.[softwareId]);
  const backendApiKey = normalizeApiKey(sub?.apiKey);

  const apiKeyFormatValid = API_KEY_REGEX.test(clientApiKey);
  const apiKeyConform = Boolean(sub) && API_KEY_REGEX.test(backendApiKey) && apiKeyFormatValid && clientApiKey === backendApiKey;

  const now = Date.now();
  const startMs = sub ? parseDateBoundsMs(sub.debutAbonnement, false) : Number.NaN;
  const endMs = sub ? parseDateBoundsMs(sub.finAbonnement, true) : Number.NaN;
  const periodPositiveGap = !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs;
  const periodValid = Boolean(sub) && periodPositiveGap && now >= startMs && now <= endMs;
  const daysRemaining = !Number.isNaN(endMs) ? Math.max(0, Math.ceil((endMs - now) / 86_400_000)) : 0;

  const nodeUnlocked = user.role === 'admin' || (Boolean(sub) && apiKeyConform && periodValid);
  const isActive = user.role === 'admin' || (getUserStatus(user) === 'autorise' && nodeUnlocked);

  return {
    softwareId,
    softwareName,
    hasSubscription: Boolean(sub),
    debutAbonnement: sub?.debutAbonnement || '',
    finAbonnement: sub?.finAbonnement || '',
    clientApiKey,
    apiKeyFormatValid,
    apiKeyConform,
    periodValid,
    daysRemaining,
    nodeUnlocked,
    isActive,
  };
}

function buildClientSoftwareAccessMap(user: StoredUser): Record<string, EvaluatedSoftwareSecurity> {
  const map: Record<string, EvaluatedSoftwareSecurity> = {};
  for (const sw of SAAS_SOFTWARES) {
    map[sw.id] = evaluateSoftwareSecurity(user, sw.id);
  }
  return map;
}

function buildClientSubscriptionsView(user: StoredUser) {
  const subs = user.subscriptions || [];
  return subs.map((sub, idx) => {
    const sec = evaluateSoftwareSecurity(user, sub.softwareId);
    return {
      no: idx + 1,
      id: sub.id,
      softwareId: sub.softwareId,
      softwareName: sub.softwareName || sec.softwareName,
      debutAbonnement: sub.debutAbonnement,
      finAbonnement: sub.finAbonnement,
      clientApiKey: sec.clientApiKey,
      apiKeyConform: sec.apiKeyConform,
      periodValid: sec.periodValid,
      daysRemaining: sec.daysRemaining,
      isActive: sec.isActive,
    };
  });
}

function sanitizeClientUser(user: StoredUser) {
  return {
    id: user.id,
    username: user.username,
    nom: user.nom || '',
    prenom: user.prenom || '',
    email: user.email || '',
    role: user.role,
    status: getUserStatus(user),
    clientApiKeys: user.clientApiKeys || {},
    subscriptionsView: buildClientSubscriptionsView(user),
    softwareAccess: buildClientSoftwareAccessMap(user),
    registrationMode: getRegistrationMode(),
  };
}

function ensureDefaultAdmin(): boolean {
  let changed = false;
  if (!store.settings) {
    store.settings = { registrationMode: 'cas1' };
    changed = true;
  }

  const ohadaAdmin = store.users.find((u) => u.username.toUpperCase() === 'OHADA');
  if (!ohadaAdmin) {
    store.users.push({
      id: 'user_admin_ohada',
      username: 'OHADA',
      nom: 'ADMIN',
      prenom: 'OHADA',
      email: 'ohada.save@gmail.com',
      passwordHash: bcrypt.hashSync('LEADER00', 10),
      role: 'admin',
      status: 'autorise',
      subscriptions: [],
      clientApiKeys: {},
      createdAt: Date.now(),
    });
    changed = true;
  } else if (ohadaAdmin.role !== 'admin' || ohadaAdmin.status !== 'autorise') {
    ohadaAdmin.role = 'admin';
    ohadaAdmin.status = 'autorise';
    changed = true;
  }

  const defaultEmail = 'ohada.save@gmail.com';
  if (!store.users.some((u) => u.username.toLowerCase() === defaultEmail)) {
    store.users.push({
      id: 'user_default_admin',
      username: defaultEmail,
      nom: 'ADMIN',
      prenom: 'E-Audit',
      email: defaultEmail,
      passwordHash: bcrypt.hashSync('LEADER00', 10),
      role: 'admin',
      status: 'autorise',
      subscriptions: [],
      clientApiKeys: {},
      createdAt: Date.now(),
    });
    changed = true;
  }
  return changed;
}

function loadStoreFromFile(): void {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreData>;
      if (Array.isArray(parsed.users)) store.users = parsed.users;
      if (Array.isArray(parsed.conversations)) store.conversations = parsed.conversations;
      if (Array.isArray(parsed.messages)) store.messages = parsed.messages;
      if (parsed.settings && (parsed.settings.registrationMode === 'cas1' || parsed.settings.registrationMode === 'cas2')) {
        store.settings = { registrationMode: parsed.settings.registrationMode };
      }
    }
  } catch (err) {
    console.warn('[Store] Failed to load persisted JSON store, starting fresh:', err);
  }

  if (ensureDefaultAdmin()) {
    saveStoreToFile();
  }
}

function saveStoreToFile(): void {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[Store] Unable to persist store to disk:', err);
  }
}

function hasNetlifyBlobsContext(): boolean {
  return Boolean((globalThis as Record<string, unknown>).netlifyBlobsContext);
}

export async function ensureStoreLoaded(forceRefresh = false): Promise<void> {
  if (hasNetlifyBlobsContext()) {
    if (!storeLoadedOnce || forceRefresh) {
      try {
        const blobStore = getStore({ name: 'eaudit-data', consistency: 'strong' });
        const parsed = (await blobStore.get('store.json', { type: 'json' })) as Partial<StoreData> | null;
        if (parsed && typeof parsed === 'object') {
          store.users = Array.isArray(parsed.users) ? parsed.users : [];
          store.conversations = Array.isArray(parsed.conversations) ? parsed.conversations : [];
          store.messages = Array.isArray(parsed.messages) ? parsed.messages : [];
        }
        if (ensureDefaultAdmin()) {
          await blobStore.setJSON('store.json', store);
        }
        storeLoadedOnce = true;
        return;
      } catch (err) {
        console.warn('[Store] Netlify Blobs read failed, falling back to local JSON:', err);
      }
    } else {
      return;
    }
  }

  if (!storeLoadedOnce) {
    loadStoreFromFile();
    storeLoadedOnce = true;
  }
}

async function saveStoreAsync(): Promise<void> {
  saveStoreToFile();
  if (hasNetlifyBlobsContext()) {
    try {
      const blobStore = getStore({ name: 'eaudit-data', consistency: 'strong' });
      await blobStore.setJSON('store.json', store);
    } catch (err) {
      console.warn('[Store] Netlify Blobs write failed:', err);
    }
  }
}

if (!IS_SERVERLESS_RUNTIME) {
  loadStoreFromFile();
  storeLoadedOnce = true;
}

// ---------------------------------------------------------------------------
// n8n Switch-Case Router & Response Normalizer (from claraApiService.ts)
// ---------------------------------------------------------------------------

const SENTINEL_DATABASE = '__INTERNAL__DATABASE__';
const SENTINEL_NOTIFICATION = '__INTERNAL__NOTIFICATION__';
const SENTINEL_LEAD_BALANCE = '__INTERNAL__LEAD_BALANCE__';
const SENTINEL_ETAT_FIN = '__INTERNAL__ETAT_FIN__';
const SENTINEL_TEMPLATE_TABLE = '__INTERNAL__TEMPLATE_TABLE__';
const SENTINEL_EDITEUR = '__INTERNAL__EDITEUR__';
const SENTINEL_DATA_ANALYST = '__INTERNAL__DATA_ANALYST__';

function resolveEndpointFromRouteKey(routeKey: string): string {
  switch (routeKey) {
    case 'design':
      return `${N8N_BASE_URL}/integration_windows`;
    case 'n8n_doc':
      return `${N8N_BASE_URL}/n8n_doc`;
    case 'htlm_processor':
      return `${N8N_BASE_URL}/htlm_processor`;
    case 'database_endpoint':
      return `${N8N_BASE_URL}/integration_database`;
    case 'cia_cours':
      return `${N8N_BASE_URL}/cia_cours_gemini`;
    case 'cia_qcm':
      return `${N8N_BASE_URL}/qcm_cia_gemini`;
    case 'cia_synthese':
      return `${N8N_BASE_URL}/synthese_cia_gemini`;
    case 'algorithme':
      return `${N8N_BASE_URL}/algorithme`;
    case 'visualisation':
      return `${N8N_BASE_URL}/visualisation`;
    case 'notification':
      return SENTINEL_NOTIFICATION;
    case 'document':
      return `${N8N_BASE_URL}/integration_document`;
    case 'implementation_modelisation':
      return `${N8N_BASE_URL}/implementation_modelisation`;
    case 'implementation_programme_controle':
      return `${N8N_BASE_URL}/implementation_programme_controle`;
    case 'implementation_cartographie':
      return `${N8N_BASE_URL}/implementation_cartographie`;
    case 'programme_controle_comptes':
      return `${N8N_BASE_URL}/programme_controle_comptes`;
    case 'revue_manager':
      return `${N8N_BASE_URL}/revue_manager`;
    case 'lead_balance':
      return SENTINEL_LEAD_BALANCE;
    case 'regles_comptables':
      return `${N8N_BASE_URL}/regles_comptables`;
    case 'recos_revision':
      return `${N8N_BASE_URL}/recos_revision`;
    case 'etat_fin':
      return SENTINEL_ETAT_FIN;
    case 'editeur':
      return SENTINEL_EDITEUR;
    case 'leadsheet':
      return `${N8N_BASE_URL}/leadsheet`;
    case 'revue_analytique':
      return `${N8N_BASE_URL}/revue_analytique`;
    case 'plan_audit':
      return `${N8N_BASE_URL}/plan_audit`;
    case 'programme_travail':
      return `${N8N_BASE_URL}/template`;
    case 'data_analyst_aleatoire_simple':
      return SENTINEL_DATA_ANALYST;
    case 'modelisation_designer':
      return `${N8N_BASE_URL}/modelisation_designer`;
    case 'recos_controle_interne':
      return `${N8N_BASE_URL}/recos_contrôle_interne_comptable`;
    case 'recos_revision_comptes':
      return `${N8N_BASE_URL}/recos_revision_compte`;
    case 'rapport_synthese_cac':
      return `${N8N_BASE_URL}/rapport_synthese_cac`;
    case 'methodo_audit':
      return `${N8N_BASE_URL}/methodo_audit`;
    case 'guide_des_commandes':
      return `${N8N_BASE_URL}/guide_des_commandes`;
    case 'guide_intelligent':
      return `${N8N_BASE_URL}/guide_intelligent`;
    case 'guide_menu_contextuel':
      return `${N8N_BASE_URL}/guide_menu_contextuel`;
    case 'guide_produit':
      return `${N8N_BASE_URL}/guide_produit`;
    case 'methodo_revision':
      return `${N8N_BASE_URL}/methodo_revision`;
    case 'heatmap_risque':
      return `${N8N_BASE_URL}/heatmap_risque`;
    case 'template_table_unicolonne':
    case 'template_table_simple':
    case 'template_table_etape_de_mission':
    case 'template_table_feuille_couverture_test_audit':
    case 'template_table_frap':
    case 'template_table_syntheses_frap':
    case 'template_table_rapport_provisoire':
    case 'template_table_rapport_final':
    case 'template_table_suivi_recos':
      return SENTINEL_TEMPLATE_TABLE;
    case 'default':
    default:
      return `${N8N_BASE_URL}/template`;
  }
}

function getN8nEndpointWithInfo(userMessage: string): { endpoint: string; caseName: string; routeKey: string } {
  const msg = userMessage;
  let routeKey: string;
  let caseName: string;

  // PRIORITÉ 1: CASES SPÉCIFIQUES (Cases 2-50)
  // Cases 11-13: CIA (Cours, QCM, Synthèse)
  if ((msg.includes('CIA') || msg.includes('cia') || msg.includes('Cia')) && (msg.includes('Cours') || msg.includes('COURS') || msg.includes('cours'))) {
    routeKey = 'cia_cours';
    caseName = 'Case 11';
  } else if ((msg.includes('CIA') || msg.includes('cia') || msg.includes('Cia')) && (msg.includes('Qcm') || msg.includes('QCM') || msg.includes('Question'))) {
    routeKey = 'cia_qcm';
    caseName = 'Case 12';
  } else if ((msg.includes('CIA') || msg.includes('cia') || msg.includes('Cia')) && (msg.includes('Synthèse') || msg.includes('Synthese') || msg.includes('synthèse') || msg.includes('synthese'))) {
    routeKey = 'cia_synthese';
    caseName = 'Case 13';
  }
  // Cases 28-34: Méthodologies, Guides et Heatmap
  else if (msg.includes('Methodo audit') || msg.includes('Methodologie audit')) {
    routeKey = 'methodo_audit';
    caseName = 'Case 28';
  } else if (msg.includes('Methodo revision') || msg.includes('Methodologie revision')) {
    routeKey = 'methodo_revision';
    caseName = 'Case 33';
  } else if (msg.includes('Guide des commandes') || msg.includes('guide des commandes')) {
    routeKey = 'guide_des_commandes';
    caseName = 'Case 29';
  } else if (msg.includes('Guide intelligent') || msg.includes('guide intelligent')) {
    routeKey = 'guide_intelligent';
    caseName = 'Case 30';
  } else if (msg.includes('Guide menu contextuel')) {
    routeKey = 'guide_menu_contextuel';
    caseName = 'Case 31';
  } else if (msg.includes('Guide produit')) {
    routeKey = 'guide_produit';
    caseName = 'Case 32';
  } else if (msg.includes('Heatmap') || msg.includes('heatmap')) {
    routeKey = 'heatmap_risque';
    caseName = 'Case 34';
  }
  // Cases 23, 25-27: Recommandations et Rapports
  else if (msg.includes('Recos contrôle interne comptable')) {
    routeKey = 'recos_controle_interne';
    caseName = 'Case 25';
  } else if (msg.includes('Recos revision des comptes')) {
    routeKey = 'recos_revision_comptes';
    caseName = 'Case 26';
  } else if (msg.includes('Recos_revision')) {
    routeKey = 'recos_revision';
    caseName = 'Case 23';
  } else if (msg.includes('Rapport de synthèse CAC')) {
    routeKey = 'rapport_synthese_cac';
    caseName = 'Case 27';
  }
  // Cases 16-22, 24: Implémentation et Programmes
  else if (msg.includes('Implementation_modelisation')) {
    routeKey = 'implementation_modelisation';
    caseName = 'Case 16';
  } else if (msg.includes('Implementation_programme_controle')) {
    routeKey = 'implementation_programme_controle';
    caseName = 'Case 17';
  } else if (msg.includes('Implementation_cartographie')) {
    routeKey = 'implementation_cartographie';
    caseName = 'Case 18';
  } else if (msg.includes('Programme_controle_comptes')) {
    routeKey = 'programme_controle_comptes';
    caseName = 'Case 19';
  } else if (msg.includes('Revue manager')) {
    routeKey = 'revue_manager';
    caseName = 'Case 20';
  } else if (msg.includes('Lead_balance')) {
    routeKey = 'lead_balance';
    caseName = 'Case 21';
  } else if (msg.includes('Règles et méthodes comptables')) {
    routeKey = 'regles_comptables';
    caseName = 'Case 22';
  } else if (msg.includes('Etat fin')) {
    routeKey = 'etat_fin';
    caseName = 'Case 24';
  }
  // Case 44: Editeur
  else if (msg.includes('Editeur') || msg.includes('editeur')) {
    routeKey = 'editeur';
    caseName = 'Case 44';
  }
  // Case 45: Leadsheet
  else if (msg.includes('Leadsheet')) {
    routeKey = 'leadsheet';
    caseName = 'Case 45';
  }
  // Case 46: Revue analytique
  else if (msg.includes('Revue analytique')) {
    routeKey = 'revue_analytique';
    caseName = 'Case 46';
  }
  // Case 48: Plan audit
  else if (msg.includes('Plan_audit')) {
    routeKey = 'plan_audit';
    caseName = 'Case 48';
  }
  // Case 49: Programme de travail
  else if (msg.includes('Programme de travail') || msg.includes('/Programme de travail') || msg.includes('programme de travail')) {
    routeKey = 'programme_travail';
    caseName = 'Case 49';
  }
  // Case 50: Data analyst
  else if (msg.includes('Data analyst') || msg.includes('Data Analyst')) {
    routeKey = 'data_analyst_aleatoire_simple';
    caseName = 'Case 50';
  }
  // Case 51: Modélisation design
  else if (msg.includes('Modélisation design') || msg.includes('Modelisation design')) {
    routeKey = 'modelisation_designer';
    caseName = 'Case 51';
  }
  // Cases 35-43: Templates de tables (génération locale)
  else if (msg.includes('Template_table_unicolonne')) {
    routeKey = 'template_table_unicolonne';
    caseName = 'Case 35';
  } else if (msg.includes('Template_table_simple')) {
    routeKey = 'template_table_simple';
    caseName = 'Case 36';
  } else if (msg.includes('Template_table_etape_de_mission')) {
    routeKey = 'template_table_etape_de_mission';
    caseName = 'Case 37';
  } else if (msg.includes('Template_table_feuille_couverture_test_audit')) {
    routeKey = 'template_table_feuille_couverture_test_audit';
    caseName = 'Case 38';
  } else if (msg.includes('Template_table_frap')) {
    routeKey = 'template_table_frap';
    caseName = 'Case 39';
  } else if (msg.includes('Template_table_synthèses_frap')) {
    routeKey = 'template_table_syntheses_frap';
    caseName = 'Case 40';
  } else if (msg.includes('Template_table_rapport_provisoire')) {
    routeKey = 'template_table_rapport_provisoire';
    caseName = 'Case 41';
  } else if (msg.includes('Template_table_rapport_final')) {
    routeKey = 'template_table_rapport_final';
    caseName = 'Case 42';
  } else if (msg.includes('Template_table_suivi_recos')) {
    routeKey = 'template_table_suivi_recos';
    caseName = 'Case 43';
  }
  // Cases 2-10: Autres fonctionnalités spécifiques
  else if (msg.includes('Design')) {
    routeKey = 'design';
    caseName = 'Case 2';
  } else if (msg.includes('n8n_doc')) {
    routeKey = 'n8n_doc';
    caseName = 'Case 3';
  } else if (msg.includes('Htlm_processor')) {
    routeKey = 'htlm_processor';
    caseName = 'Case 4';
  } else if (msg.includes('Algorithme')) {
    routeKey = 'algorithme';
    caseName = 'Case 6';
  } else if (msg.includes('Visualisation')) {
    routeKey = 'visualisation';
    caseName = 'Case 7';
  } else if (msg.includes('Document')) {
    routeKey = 'document';
    caseName = 'Case 9';
  } else if (msg.includes('Database')) {
    routeKey = 'database_endpoint';
    caseName = 'Case 10';
  }
  // PRIORITÉ 2: CASES PAR DÉFAUT (Cases 1 et 8)
  else if (!msg.includes('Command') && !msg.includes('command') && !msg.includes('/')) {
    routeKey = 'notification';
    caseName = 'Case 8';
  } else {
    routeKey = 'default';
    caseName = 'Case 1';
  }

  const endpoint = resolveEndpointFromRouteKey(routeKey);
  console.log(`🔀 Router → ${caseName} : ${routeKey} -> ${endpoint}`);
  return { endpoint, caseName, routeKey };
}

function detectTableType(tableKey: string, tableData: unknown): 'header' | 'data_array' | 'download' | 'unknown' {
  const lowerKey = tableKey.toLowerCase();

  if (tableData && typeof tableData === 'object' && !Array.isArray(tableData)) {
    const record = tableData as Record<string, unknown>;
    const keys = Object.keys(record);
    const hasSimpleValues = keys.every((k) => typeof record[k] !== 'object' || record[k] === null);

    const hasDownloadKeywords = lowerKey.includes('telecharger') || lowerKey.includes('download') || keys.some((k) => k.toLowerCase().includes('telecharger'));
    const hasUrls = keys.some((k) => typeof record[k] === 'string' && ((record[k] as string).startsWith('http://') || (record[k] as string).startsWith('https://')));

    if (hasDownloadKeywords || hasUrls) {
      return 'download';
    }

    if (hasSimpleValues) {
      return 'header';
    }
  }

  if (Array.isArray(tableData) && tableData.length > 0) {
    return 'data_array';
  }

  return 'unknown';
}

function convertHeaderTableToMarkdown(data: Record<string, unknown>, tableIndex = 0): string {
  const entries = Object.entries(data);

  if (tableIndex === 0) {
    let md = '| Rubrique | Description |\n|----------|-------------|\n';
    entries.forEach(([key, value]) => {
      const formattedKey = key.charAt(0).toUpperCase() + key.slice(1);
      md += `| **${formattedKey}** | ${String(value ?? '-')} |\n`;
    });
    return md + '\n';
  }

  if (entries.length === 1) {
    const [key, value] = entries[0];
    const headerText = key.charAt(0).toUpperCase() + key.slice(1);
    const cellValue = String(value ?? '')
      .replace(/\\n/g, '\n')
      .replace(/\n/g, '\n\n')
      .trim();
    let md = `\n| **${headerText}** |\n`;
    md += `|${'-'.repeat(headerText.length + 6)}|\n`;
    md += `| ${cellValue.replace(/\n\n/g, '<br><br>')} |\n\n`;
    return md;
  }

  let md = '| Rubrique | Description |\n|----------|-------------|\n';
  entries.forEach(([key, value]) => {
    const formattedKey = key.charAt(0).toUpperCase() + key.slice(1);
    md += `| **${formattedKey}** | ${String(value ?? '-')} |\n`;
  });
  return md + '\n\n';
}

function convertArrayTableToMarkdown(tableName: string, data: Record<string, unknown>[]): string {
  if (!data || data.length === 0) {
    return tableName ? `### ${tableName}\n\n*Aucune donnée disponible*\n\n` : '';
  }

  let md = tableName ? `### ${tableName}\n\n` : '';
  const columns = Object.keys(data[0]);
  const headers = columns.map((col) => col.charAt(0).toUpperCase() + col.slice(1).replace(/_/g, ' '));

  md += '| ' + headers.join(' | ') + ' |\n';
  md += '|' + columns.map(() => '---').join('|') + '|\n';

  data.forEach((row) => {
    const cells = columns.map((col) => {
      const value = row[col];
      if (value === null || value === undefined) return '-';
      let cleanValue = String(value).replace(/\|/g, '\\|').replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
      if (cleanValue.length > 200) {
        cleanValue = cleanValue.substring(0, 197) + '...';
      }
      return cleanValue || '-';
    });
    md += '| ' + cells.join(' | ') + ' |\n';
  });

  return md + '\n';
}

function convertDownloadTableToMarkdown(data: unknown): string {
  let md = '## 📥 Ressources et Téléchargements\n\n';
  if (data && typeof data === 'object') {
    Object.entries(data as Record<string, unknown>).forEach(([key, value]) => {
      const formattedKey = key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
      if (typeof value === 'string' && (value.startsWith('http://') || value.startsWith('https://'))) {
        md += `🔗 **[${formattedKey}](${value})**\n\n`;
      } else {
        md += `**${formattedKey}**: ${String(value ?? '')}\n\n`;
      }
    });
  } else {
    md += `${String(data ?? '')}\n\n`;
  }
  return md;
}

function convertGenericStructureToMarkdown(data: unknown, depth = 0): string {
  let md = '';
  const indent = '  '.repeat(depth);

  if (Array.isArray(data)) {
    data.forEach((item, index) => {
      md += `${indent}- **Item ${index + 1}**:\n`;
      md += convertGenericStructureToMarkdown(item, depth + 1);
    });
  } else if (typeof data === 'object' && data !== null) {
    Object.entries(data as Record<string, unknown>).forEach(([key, value]) => {
      if (typeof value === 'object' && value !== null) {
        md += `${indent}**${key}**:\n`;
        md += convertGenericStructureToMarkdown(value, depth + 1);
      } else {
        md += `${indent}**${key}**: ${String(value ?? '')}\n`;
      }
    });
  } else {
    md += `${indent}${String(data ?? '')}\n`;
  }
  return md;
}

function isModelisationDesignKey(key: string): boolean {
  const norm = key
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[[\]\s_-]+/g, ' ')
    .trim();
  return norm === 'modelisation design' || norm === 'design modelisation';
}

function normalizeColToken(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getObjectEntryCaseInsensitive(obj: Record<string, unknown>, targetKey: string): unknown {
  if (targetKey in obj) return obj[targetKey];
  const normTarget = normalizeColToken(targetKey);
  const foundKey = Object.keys(obj).find((k) => normalizeColToken(k) === normTarget);
  return foundKey ? obj[foundKey] : undefined;
}

function findDesignLevelValue(designObj: Record<string, unknown>, levelNum: number): unknown {
  const regex = new RegExp(`^\\[?\\s*niveau\\s*${levelNum}\\s*\\]?$`, 'i');
  const key = Object.keys(designObj).find((k) => regex.test(k.trim()));
  return key ? designObj[key] : undefined;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getRiskCellClass(colName: string, cellValue: string): string {
  const normCol = normalizeColToken(colName);
  const isRiskColumn = normCol.includes('critic') || normCol.includes('probab') || normCol.includes('impact') || normCol.includes('priorit') || normCol.includes('niveau');
  if (!isRiskColumn) return '';

  const normVal = normalizeColToken(cellValue);
  if (normVal.includes('critique') || normVal.includes('eleve') || /\bforte?\b/.test(normVal) || normVal.includes('high') || normVal.includes('(p1)')) {
    return 'eaudit-cell-risk-high';
  }
  if (normVal.includes('moyen') || normVal.includes('modere') || normVal.includes('medium') || normVal.includes('(p2)') || normVal.includes('(p3)')) {
    return 'eaudit-cell-risk-med';
  }
  if (normVal.includes('faible') || normVal.includes('mineur') || normVal.includes('low') || normVal.includes('(p4)')) {
    return 'eaudit-cell-risk-low';
  }
  return '';
}

function buildColumnPathsFromDesignSpec(designSpec: Record<string, unknown>): {
  pathMap: Map<string, string[]>;
  orderedNormKeys: string[];
} {
  const pathMap = new Map<string, string[]>();
  const orderedNormKeys: string[] = [];

  const registerPath = (leafName: string, path: string[]) => {
    const norm = normalizeColToken(leafName);
    if (!norm) return;
    if (!pathMap.has(norm)) {
      orderedNormKeys.push(norm);
    }
    pathMap.set(norm, path.filter(Boolean));
  };

  const designBlocks: Array<Record<string, unknown>> = [];
  if (findDesignLevelValue(designSpec, 1) !== undefined) {
    designBlocks.push(designSpec);
  } else {
    Object.values(designSpec).forEach((val) => {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        designBlocks.push(val as Record<string, unknown>);
      }
    });
  }

  designBlocks.forEach((block) => {
    const rawL1 = findDesignLevelValue(block, 1);
    const l1 = Array.isArray(rawL1) ? String(rawL1[0] ?? '').trim() : typeof rawL1 === 'string' ? rawL1.trim() : '';
    const rawL2 = findDesignLevelValue(block, 2);
    const rawL3 = findDesignLevelValue(block, 3);
    const rawL4 = findDesignLevelValue(block, 4);
    const rawCovered = getObjectEntryCaseInsensitive(block, 'Colonnes couvertes');

    if (Array.isArray(rawL2)) {
      rawL2.forEach((item2) => {
        const name2 = String(item2 ?? '').trim();
        if (!name2) return;
        const children3 = rawL3 && typeof rawL3 === 'object' && !Array.isArray(rawL3) ? getObjectEntryCaseInsensitive(rawL3 as Record<string, unknown>, name2) : undefined;

        if (Array.isArray(children3) && children3.length > 0) {
          children3.forEach((item3) => {
            const name3 = String(item3 ?? '').trim();
            if (!name3) return;
            const children4 = rawL4 && typeof rawL4 === 'object' && !Array.isArray(rawL4) ? getObjectEntryCaseInsensitive(rawL4 as Record<string, unknown>, name3) : undefined;

            if (Array.isArray(children4) && children4.length > 0) {
              children4.forEach((item4) => {
                const name4 = String(item4 ?? '').trim();
                if (name4) registerPath(name4, [l1, name2, name3, name4]);
              });
            } else {
              registerPath(name3, [l1, name2, name3]);
            }
          });
        } else {
          registerPath(name2, [l1, name2]);
        }
      });
    } else if (rawL2 && typeof rawL2 === 'object') {
      Object.entries(rawL2 as Record<string, unknown>).forEach(([group2, children]) => {
        if (Array.isArray(children)) {
          children.forEach((leaf) => {
            const leafName = String(leaf ?? '').trim();
            if (leafName) registerPath(leafName, [l1, group2.trim(), leafName]);
          });
        }
      });
    }

    if (Array.isArray(rawCovered)) {
      rawCovered.forEach((colItem) => {
        const colName = String(colItem ?? '').trim();
        if (!colName) return;
        const norm = normalizeColToken(colName);
        if (!pathMap.has(norm)) {
          registerPath(colName, l1 ? [l1, colName] : [colName]);
        }
      });
    }
  });

  return { pathMap, orderedNormKeys };
}

function convertDesignTableToHtml(data: Record<string, unknown>[], designSpec: Record<string, unknown>): string {
  if (!Array.isArray(data) || data.length === 0) {
    return '\n\n*Aucune donnée disponible*\n\n';
  }

  const rawColumns = Object.keys(data[0]);
  const { pathMap, orderedNormKeys } = buildColumnPathsFromDesignSpec(designSpec);

  const rawColByNorm = new Map<string, string>();
  rawColumns.forEach((col) => {
    rawColByNorm.set(normalizeColToken(col), col);
  });

  const firstCoveredIdx = rawColumns.findIndex((c) => pathMap.has(normalizeColToken(c)));
  const leadingUncovered = firstCoveredIdx > 0 ? rawColumns.slice(0, firstCoveredIdx) : [];
  const usedNorms = new Set<string>(leadingUncovered.map((c) => normalizeColToken(c)));
  const finalColumns: Array<{ rawKey: string; path: string[] }> = [];

  const formatLeafDisplay = (col: string) => (normalizeColToken(col) === 'no' ? 'N°' : col.charAt(0).toUpperCase() + col.slice(1).replace(/_/g, ' '));

  leadingUncovered.forEach((col) => {
    finalColumns.push({ rawKey: col, path: [formatLeafDisplay(col)] });
  });

  orderedNormKeys.forEach((norm) => {
    const matchedRaw = rawColByNorm.get(norm);
    if (matchedRaw && !usedNorms.has(norm)) {
      usedNorms.add(norm);
      finalColumns.push({ rawKey: matchedRaw, path: pathMap.get(norm) || [formatLeafDisplay(matchedRaw)] });
    }
  });

  rawColumns.forEach((col) => {
    const norm = normalizeColToken(col);
    if (!usedNorms.has(norm)) {
      usedNorms.add(norm);
      finalColumns.push({ rawKey: col, path: pathMap.get(norm) || [formatLeafDisplay(col)] });
    }
  });

  const colCount = finalColumns.length;
  const maxDepth = Math.max(1, ...finalColumns.map((c) => c.path.length));
  const occupied: boolean[][] = Array.from({ length: maxDepth }, () => Array<boolean>(colCount).fill(false));

  let theadHtml = '';
  for (let r = 0; r < maxDepth; r++) {
    let rowHtml = '';
    for (let c = 0; c < colCount; c++) {
      if (occupied[r][c]) continue;
      const path = finalColumns[c].path;
      if (r >= path.length) continue;

      const label = path[r];
      const isLeaf = r === path.length - 1;
      const rowspan = isLeaf ? maxDepth - r : 1;
      let colspan = 1;

      if (!isLeaf) {
        const prefix = path.slice(0, r + 1).join('\u0000');
        for (let c2 = c + 1; c2 < colCount; c2++) {
          if (occupied[r][c2]) break;
          const p2 = finalColumns[c2].path;
          if (p2.length <= r + 1) break;
          if (p2.slice(0, r + 1).join('\u0000') !== prefix) break;
          colspan++;
        }
      }

      for (let rr = r; rr < r + rowspan; rr++) {
        for (let cc = c; cc < c + colspan; cc++) {
          occupied[rr][cc] = true;
        }
      }

      const attrs = (colspan > 1 ? ` colspan="${colspan}"` : '') + (rowspan > 1 ? ` rowspan="${rowspan}"` : '');
      rowHtml += `<th${attrs}>${escapeHtml(label)}</th>`;
    }
    theadHtml += `<tr>${rowHtml}</tr>`;
  }

  let tbodyHtml = '';
  data.forEach((row) => {
    let rowCellsHtml = '';
    finalColumns.forEach(({ rawKey }) => {
      const value = row ? row[rawKey] : undefined;
      const rawStr = value === null || value === undefined || String(value).trim() === '' ? '-' : String(value).trim();
      const riskClass = rawStr !== '-' ? getRiskCellClass(rawKey, rawStr) : '';
      const classAttr = riskClass ? ` class="${riskClass}"` : '';
      const safeText = escapeHtml(rawStr).replace(/\r?\n/g, '<br/>');
      rowCellsHtml += `<td${classAttr}>${safeText}</td>`;
    });
    tbodyHtml += `<tr>${rowCellsHtml}</tr>`;
  });

  return `\n\n<table class="eaudit-design-table min-w-full" data-design-table="true"><thead>${theadHtml}</thead><tbody>${tbodyHtml}</tbody></table>\n\n`;
}

function renderTableBlock(tableKey: string, tableData: unknown, index: number, designSpec?: Record<string, unknown> | null): string {
  const tableType = detectTableType(tableKey, tableData);
  switch (tableType) {
    case 'header':
      return convertHeaderTableToMarkdown(tableData as Record<string, unknown>, index);
    case 'data_array':
      if (designSpec) {
        return convertDesignTableToHtml(tableData as Record<string, unknown>[], designSpec);
      }
      return convertArrayTableToMarkdown('', tableData as Record<string, unknown>[]);
    case 'download':
      return convertDownloadTableToMarkdown(tableData);
    default:
      return convertGenericStructureToMarkdown({ [tableKey]: tableData });
  }
}

function convertStructuredDataToMarkdown(data: Record<string, unknown>): string {
  let markdown = '';
  try {
    // Format Programme contrôle comptes: Tableau entete + Tableau processus
    if ('Tableau entete' in data && 'Tableau processus' in data) {
      const tableauEntete = data['Tableau entete'];
      if (tableauEntete && typeof tableauEntete === 'object' && !Array.isArray(tableauEntete)) {
        markdown += convertHeaderTableToMarkdown(tableauEntete as Record<string, unknown>, 0);
      }
      const tableauProcessus = data['Tableau processus'];
      if (Array.isArray(tableauProcessus)) {
        markdown += convertArrayTableToMarkdown('', tableauProcessus as Record<string, unknown>[]);
      }
      return markdown;
    }

    const etapeMissionKey = Object.keys(data).find((key) => key.toLowerCase().includes('etape') || key.toLowerCase().includes('mission') || key.toLowerCase().includes('programme') || key.toLowerCase().includes('recos') || key.toLowerCase().includes('tableau')) || Object.keys(data)[0];
    const etapeMission = data[etapeMissionKey];
    if (!Array.isArray(etapeMission)) {
      return convertGenericStructureToMarkdown(data);
    }

    let designSpec: Record<string, unknown> | null = null;
    const rootDesignKey = Object.keys(data).find((k) => isModelisationDesignKey(k));
    if (rootDesignKey && data[rootDesignKey] && typeof data[rootDesignKey] === 'object' && !Array.isArray(data[rootDesignKey])) {
      designSpec = data[rootDesignKey] as Record<string, unknown>;
    }

    // Format Case 25: Toutes les tables dans un seul objet [{ "table 1": ..., "table 2": ... }]
    if (etapeMission.length === 1 && etapeMission[0] && typeof etapeMission[0] === 'object' && !Array.isArray(etapeMission[0])) {
      const firstElement = etapeMission[0] as Record<string, unknown>;
      const keys = Object.keys(firstElement);
      const inlineDesignKey = keys.find((k) => isModelisationDesignKey(k));
      if (!designSpec && inlineDesignKey && firstElement[inlineDesignKey] && typeof firstElement[inlineDesignKey] === 'object' && !Array.isArray(firstElement[inlineDesignKey])) {
        designSpec = firstElement[inlineDesignKey] as Record<string, unknown>;
      }
      const hasTableKeys = keys.some((key) => /^table\s+\d+$/i.test(key));
      if (hasTableKeys) {
        const sortedKeys = keys
          .filter((k) => !isModelisationDesignKey(k))
          .sort((a, b) => {
            const numA = parseInt(a.match(/\d+/)?.[0] || '0', 10);
            const numB = parseInt(b.match(/\d+/)?.[0] || '0', 10);
            return numA - numB;
          });
        sortedKeys.forEach((tableKey, index) => {
          markdown += renderTableBlock(tableKey, firstElement[tableKey], index, designSpec);
        });
        return markdown;
      }
    }

    if (!designSpec) {
      for (const item of etapeMission) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const itemObj = item as Record<string, unknown>;
          const dk = Object.keys(itemObj).find((k) => isModelisationDesignKey(k));
          if (dk && itemObj[dk] && typeof itemObj[dk] === 'object' && !Array.isArray(itemObj[dk])) {
            designSpec = itemObj[dk] as Record<string, unknown>;
            break;
          }
        }
      }
    }

    // Format original: chaque table dans un objet séparé
    (etapeMission as Record<string, unknown>[]).forEach((tableObj, index) => {
      if (!tableObj || typeof tableObj !== 'object') return;
      const tableKey = Object.keys(tableObj)[0];
      if (!tableKey) return;
      if (isModelisationDesignKey(tableKey) && designSpec) return;
      markdown += renderTableBlock(tableKey, tableObj[tableKey], index, designSpec);
    });
  } catch (err) {
    markdown = `**Erreur de conversion**\n\n\`\`\`json\n${JSON.stringify(data, null, 2)}\n\`\`\``;
    console.error('[Normalizer] Error:', err);
  }
  return markdown;
}

function generateTemplateTable(routeKey: string): string {
  const templates: Record<string, Record<string, unknown>> = {
    template_table_unicolonne: {
      'Etape mission - Flowise': [{ 'table 1': [{ Table_unicolonne: '' }] }],
    },
    template_table_simple: {
      'Etape mission - audit': [
        {
          'table 1': Array.from({ length: 10 }, (_, i) => ({
            No: i + 1,
            'Colonne A': '',
            'Colonne B': '',
            'Colonne C': '',
            'Colonne D': '',
            'Colonne E': '',
          })),
        },
      ],
    },
    template_table_etape_de_mission: {
      'Etape mission - preparation': [
        {
          'table 1': {
            'Etape de mission': '',
            Norme: ' ',
            Méthode: '',
            Reference: 'Etape-001',
          },
        },
        {
          'table 2': Array.from({ length: 10 }, (_, i) => ({
            No: i + 1,
            'Colonne A': '',
            'Colonne B': '',
            'Colonne C': '',
            'Colonne D': '',
            'Colonne E': '',
          })),
        },
      ],
    },
    template_table_feuille_couverture_test_audit: {
      'Etape mission - Feuille couverture': [
        {
          'table 1': {
            'Etape de mission': 'Feuille couverture',
            Norme: ' ',
            Méthode: '',
            Reference: 'Feuille couverture-001',
          },
        },
        { 'table 2': { OBJECTIFS: '' } },
        { 'table 3': { '1': '', '2': ' ', '3': '', '4': '' } },
        { 'table 4': { 'Résultats des tests': '' } },
        {
          'table 5': Array.from({ length: 10 }, () => ({
            No: '',
            'domaines ': '',
            Transaction: '',
            'Solde Théorique ': '',
            'Solde Physique ': '',
            Ecart: '',
            Assertion: '',
            CTR1: '',
            'CTR 2': '',
            'CTR 3': '',
            Description: '',
            Conclusion: '',
          })),
        },
      ],
    },
    template_table_frap: {
      'Etape mission - Frap': [
        {
          'table 1': {
            'Etape de mission': 'Frap',
            Norme: '14.3 Évaluation des constats',
            Méthode: "Méthode des constats d'audit par les risques critiques",
            Reference: 'Frap-001',
          },
        },
        { 'table 2': { Intitule: '' } },
        { 'table 3': { Observation: '' } },
        { 'table 4': { Constat: '' } },
        { 'table 5': { Risque: '' } },
        { 'table 6': { Recommendation: '' } },
      ],
    },
    template_table_syntheses_frap: {
      'Etape mission - Synthèse': [
        {
          'table 1': {
            'Etape de mission': 'Synthèse',
            Norme: '',
            Méthode: '',
            Reference: 'Synthèse-001',
          },
        },
        {
          'table 2': Array.from({ length: 10 }, (_, i) => ({
            no: i + 1,
            Intitule: '',
            Observation: '',
            Constat: '',
            Risque: '',
            Recommandation: '',
          })),
        },
      ],
    },
    template_table_rapport_provisoire: {
      'Etape mission - Rapport provisoire': [
        {
          'table 1': {
            'Etape de mission': 'Rapport provisoire',
            Norme: ' ',
            Méthode: '',
            Reference: 'Rapport provisoire-001',
          },
        },
        {
          'table 2': Array.from({ length: 10 }, (_, i) => ({
            no: i + 1,
            Intitule: '',
            Observation: '',
            Constat: '',
            Risque: '',
            Recommandation: '',
            'Commentaire audite': '',
            'Commentaire auditeur': '',
          })),
        },
      ],
    },
    template_table_rapport_final: {
      'Etape mission - Rapport final': [
        {
          'table 1': {
            'Etape de mission': 'Rapport final',
            Norme: ' ',
            Méthode: '',
            Reference: 'Rapport final-001',
          },
        },
        {
          'table 2': Array.from({ length: 10 }, (_, i) => ({
            no: i + 1,
            Intitule: '',
            Observation: '',
            Constat: '',
            Risque: '',
            Recommandation: '',
            'Commentaire audite': '',
            'Commentaire auditeur': '',
            'Plan action': '',
            Responsable: '',
            Delai: '',
          })),
        },
      ],
    },
    template_table_suivi_recos: {
      'Etape mission - Suivis des recos': [
        {
          'table 1': {
            'Etape de mission': 'Suivis des recos',
            Norme: ' ',
            Méthode: '',
            Reference: 'Suivis des recos-001',
          },
        },
        {
          'table 2': Array.from({ length: 10 }, (_, i) => ({
            no: i + 1,
            Intitule: '',
            Observation: '',
            Constat: '',
            Risque: '',
            Recommandation: '',
            'Commentaire audite': '',
            'Commentaire auditeur': '',
            'Plan action': '',
            Responsable: '',
            Delai: '',
            'Evaluation Risque': '',
          })),
        },
      ],
    },
  };

  const templateData = templates[routeKey];
  if (!templateData) {
    return `**Erreur**: Template non trouvé pour ${routeKey}`;
  }
  return convertStructuredDataToMarkdown(templateData);
}

function stripMarkdownJsonFence(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith('`json')) {
    cleaned = cleaned.substring(5);
  }
  cleaned = cleaned
    .replace(/^```json\s*/gm, '')
    .replace(/```\s*$/gm, '')
    .trim();
  cleaned = cleaned.replace(/^`+/, '').replace(/`+$/, '').trim();
  return cleaned;
}

function countQcmQuestions(etapeMission: unknown): number {
  let totalQuestions = 0;
  if (Array.isArray(etapeMission)) {
    etapeMission.forEach((tableObj) => {
      if (tableObj && typeof tableObj === 'object') {
        Object.values(tableObj as Record<string, unknown>).forEach((rows) => {
          if (Array.isArray(rows)) {
            totalQuestions += rows.filter((row) => row && typeof row === 'object' && 'Question' in row && 'Option' in row).length;
          }
        });
      }
    });
  }
  return totalQuestions;
}

function normalizeN8nResponse(rawResult: unknown, endpoint?: string): { content: string; metadata: Record<string, unknown> } {
  if (!rawResult) {
    return { content: '❌ Réponse vide du workflow n8n.', metadata: { format: 'error' } };
  }

  let result: unknown = rawResult;

  // 0. EXTRACTION PRÉALABLE: response.body[0].data
  if (result && typeof result === 'object' && !Array.isArray(result) && 'response' in result) {
    const resp = (result as Record<string, unknown>).response;
    if (resp && typeof resp === 'object' && 'body' in resp && Array.isArray((resp as Record<string, unknown>).body)) {
      const bodyArr = (resp as Record<string, unknown>).body as unknown[];
      if (bodyArr.length > 0 && bodyArr[0] && typeof bodyArr[0] === 'object' && 'data' in bodyArr[0]) {
        result = [{ data: (bodyArr[0] as Record<string, unknown>).data }];
      }
    }
  }

  // FORMAT CASE 49 & FORMAT 9: Array with "output" containing JSON inside markdown fence
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'output' in result[0]) {
    const outputContent = (result[0] as Record<string, unknown>).output;
    if (typeof outputContent === 'string' && (outputContent.includes('```json') || outputContent.trim().startsWith('`json'))) {
      try {
        const cleanedOutput = stripMarkdownJsonFence(outputContent);
        const parsedData = JSON.parse(cleanedOutput) as unknown;

        const maybeFirst = Array.isArray(parsedData) ? parsedData[0] : parsedData;
        if (maybeFirst && typeof maybeFirst === 'object' && 'Sous-section' in maybeFirst) {
          const dataArray = Array.isArray(parsedData) ? parsedData : [parsedData];
          const firstSection = String((dataArray[0] as Record<string, unknown>)['Sous-section'] || '');
          const isMethodoAudit = Boolean(endpoint?.includes('methodo_audit')) || firstSection.toLowerCase().includes('étape') || firstSection.toLowerCase().includes('etape') || firstSection.toLowerCase().includes('rôle');
          return {
            content: isMethodoAudit ? `__CIA_METHODO_ACCORDION__${JSON.stringify(dataArray)}` : `__CIA_ACCORDION__${JSON.stringify(dataArray)}`,
            metadata: {
              format: isMethodoAudit ? 'cia_methodo_accordion' : 'cia_accordion',
              totalSections: dataArray.length,
              extractedFromMarkdown: true,
            },
          };
        }

        result = [{ data: parsedData }];
      } catch (parseError) {
        const errMsg = parseError instanceof Error ? parseError.message : String(parseError);
        return {
          content: `**Erreur de parsing JSON**\n\nLe serveur a retourné des données mais le format JSON est invalide.\n\n**Détails de l'erreur:**\n${errMsg}\n\n**Contenu brut (premiers 500 caractères):**\n\`\`\`\n${outputContent.substring(0, 500)}\n\`\`\``,
          metadata: { error: 'JSON parse error', format: 'case49_output_markdown_error' },
        };
      }
    }
  }

  // FORMAT NEW: Response containing "markdown" key (array or object)
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'markdown' in result[0]) {
    const firstItem = result[0] as Record<string, unknown>;
    return {
      content: String(firstItem.markdown ?? ''),
      metadata: {
        format: 'markdown_response',
        tables_found: firstItem.tableCount ?? 0,
        totalItems: result.length,
      },
    };
  }
  if (result && typeof result === 'object' && !Array.isArray(result) && 'markdown' in result) {
    const obj = result as Record<string, unknown>;
    return {
      content: String(obj.markdown ?? ''),
      metadata: {
        format: 'markdown_response',
        tables_found: obj.tableCount ?? 0,
      },
    };
  }

  // FORMAT 7 (METHODO REVISION): Wrapped in [CADRAGE PEDAGOGIQUE] / CADRAGE / PEDAGOGIQUE
  if (Array.isArray(result) && result.length > 0) {
    for (const item of result) {
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        const sectionKey = Object.keys(record).find((key) => key.includes('[CADRAGE PEDAGOGIQUE]') || key.includes('CADRAGE') || key.includes('PEDAGOGIQUE'));
        if (sectionKey && Array.isArray(record[sectionKey])) {
          const sectionData = record[sectionKey] as unknown[];
          if (sectionData.length > 0 && sectionData[0] && typeof sectionData[0] === 'object' && 'Sous-section' in sectionData[0] && 'Sub-items' in sectionData[0]) {
            return {
              content: `__METHODO_REVISION_ACCORDION__${JSON.stringify(sectionData)}`,
              metadata: { format: 'methodo_revision_accordion', totalSections: sectionData.length, wrapped: true },
            };
          }
        }
      }
    }
  }

  // FORMAT 7 (METHODO REVISION): Direct structure with Sous-section / Sub-items matching methodo_revision patterns
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'Sous-section' in result[0] && 'Sub-items' in result[0]) {
    const firstSection = String((result[0] as Record<string, unknown>)['Sous-section'] || '');
    const isMethodoRevision = Boolean(endpoint?.includes('methodo_revision')) || firstSection.includes('AA') || firstSection.includes('Rapprochements') || firstSection.includes('Cadrage') || firstSection.toLowerCase().includes('audit') || firstSection.toLowerCase().includes('contrôle');
    if (isMethodoRevision && !endpoint?.includes('methodo_audit') && !endpoint?.includes('cia_cours')) {
      return {
        content: `__METHODO_REVISION_ACCORDION__${JSON.stringify(result)}`,
        metadata: { format: 'methodo_revision_accordion', totalSections: result.length },
      };
    }
  }

  // FORMAT 6 (CIA QCM): error + raw markdown JSON or direct "Etape mission - CIA"
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'error' in result[0] && 'raw' in result[0]) {
    const firstItem = result[0] as Record<string, unknown>;
    const rawContent = String(firstItem.raw || '');
    const jsonMatch = rawContent.match(/```json\s*([\s\S]*?)\s*```/);
    if (jsonMatch && jsonMatch[1]) {
      try {
        const parsedData = JSON.parse(jsonMatch[1].trim()) as unknown;
        if (parsedData && typeof parsedData === 'object' && 'Etape mission - CIA' in parsedData) {
          const dataArray = Array.isArray(parsedData) ? parsedData : [parsedData];
          const etapeMission = (dataArray[0] as Record<string, unknown>)['Etape mission - CIA'];
          return {
            content: `__CIA_QCM_ACCORDION__${JSON.stringify(dataArray)}`,
            metadata: {
              format: 'cia_qcm_accordion',
              qcmGroupsCount: Array.isArray(etapeMission) ? etapeMission.length : 0,
              totalQuestions: countQcmQuestions(etapeMission),
              extractedFromMarkdown: true,
            },
          };
        }
        if (parsedData && typeof parsedData === 'object' && 'Sous-section' in parsedData) {
          const dataArray = Array.isArray(parsedData) ? parsedData : [parsedData];
          const firstSection = String((dataArray[0] as Record<string, unknown>)['Sous-section'] || '');
          const isMethodoAudit = firstItem.endpoint === 'methodo_audit' || Boolean(endpoint?.includes('methodo_audit')) || firstSection.toLowerCase().includes('étape');
          return {
            content: isMethodoAudit ? `__CIA_METHODO_ACCORDION__${JSON.stringify(dataArray)}` : `__CIA_ACCORDION__${JSON.stringify(dataArray)}`,
            metadata: {
              format: isMethodoAudit ? 'cia_methodo_accordion' : 'cia_accordion',
              totalSections: dataArray.length,
              extractedFromMarkdown: true,
            },
          };
        }
      } catch (e) {
        console.error('[Normalizer] Failed extracting JSON from error/raw:', e);
      }
    }
  }

  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'Etape mission - CIA' in result[0]) {
    const etapeMission = (result[0] as Record<string, unknown>)['Etape mission - CIA'];
    return {
      content: `__CIA_QCM_ACCORDION__${JSON.stringify(result)}`,
      metadata: {
        format: 'cia_qcm_accordion',
        qcmGroupsCount: Array.isArray(etapeMission) ? etapeMission.length : 0,
        totalQuestions: countQcmQuestions(etapeMission),
      },
    };
  }

  // FORMAT 7 (GUIDE DES COMMANDES): Array with data containing Sous-section / Sub-items
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'data' in result[0]) {
    const dataField = (result[0] as Record<string, unknown>).data;
    if (Array.isArray(dataField) && dataField.length > 0 && dataField[0] && typeof dataField[0] === 'object' && 'Sous-section' in dataField[0] && 'Sub-items' in dataField[0]) {
      return {
        content: `__GUIDE_COMMANDES_ACCORDION__${JSON.stringify(result)}`,
        metadata: { format: 'guide_commandes_accordion', totalSections: dataField.length },
      };
    }
  }

  // FORMAT 8 (HEATMAP RISQUE): Array with data containing "Etape mission - Cartographie"
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'data' in result[0]) {
    const dataContent = (result[0] as Record<string, unknown>).data;
    if (dataContent && typeof dataContent === 'object' && !Array.isArray(dataContent)) {
      const dataObj = dataContent as Record<string, unknown>;
      const cartographieKey = Object.keys(dataObj).find((key) => key.toLowerCase().includes('etape') && key.toLowerCase().includes('cartographie'));
      if (cartographieKey && Array.isArray(dataObj[cartographieKey])) {
        const tables = dataObj[cartographieKey] as unknown[];
        if (tables.length >= 2 && tables[0] && typeof tables[0] === 'object' && tables[1] && typeof tables[1] === 'object') {
          const t1 = tables[0] as Record<string, unknown>;
          const t2 = tables[1] as Record<string, unknown>;
          const k1 = Object.keys(t1)[0];
          const k2 = Object.keys(t2)[0];
          if (k1 && k2 && typeof t1[k1] === 'object' && !Array.isArray(t1[k1]) && Array.isArray(t2[k2])) {
            return {
              content: `__HEATMAP_RISQUE_ACCORDION__${JSON.stringify(result)}`,
              metadata: {
                format: 'heatmap_risque_accordion',
                totalRisques: (t2[k2] as unknown[]).length,
                cartographieKey,
              },
            };
          }
        }
      }
    }
  }

  // FORMAT 5 (CIA COURS & METHODO AUDIT): Direct structure with "Sous-section" / "Sub-items"
  if (Array.isArray(result) && result.length > 0 && result[0] && typeof result[0] === 'object' && 'Sous-section' in result[0] && 'Sub-items' in result[0]) {
    const firstSection = String((result[0] as Record<string, unknown>)['Sous-section'] || '');
    const isMethodoAudit = Boolean(endpoint?.includes('methodo_audit')) || firstSection.toLowerCase().includes('étape') || firstSection.toLowerCase().includes('etape');
    return {
      content: isMethodoAudit ? `__CIA_METHODO_ACCORDION__${JSON.stringify(result)}` : `__CIA_ACCORDION__${JSON.stringify(result)}`,
      metadata: {
        format: isMethodoAudit ? 'cia_methodo_accordion' : 'cia_accordion',
        totalSections: result.length,
      },
    };
  }

  // FORMAT 4A: Direct object with "data" property
  if (result && typeof result === 'object' && !Array.isArray(result) && 'data' in result) {
    const dataContent = (result as Record<string, unknown>).data;
    if (dataContent && typeof dataContent === 'object' && !Array.isArray(dataContent)) {
      const md = convertStructuredDataToMarkdown(dataContent as Record<string, unknown>);
      return {
        content: md,
        metadata: { format: 'programme_travail_data_object', contentLength: md.length },
      };
    }
  }

  // FORMAT 4B & FORMAT 1: Array responses
  if (Array.isArray(result) && result.length > 0) {
    const firstItem = result[0] as Record<string, unknown>;
    if (firstItem && typeof firstItem === 'object' && 'data' in firstItem && firstItem.data && typeof firstItem.data === 'object') {
      const md = convertStructuredDataToMarkdown(firstItem.data as Record<string, unknown>);
      return {
        content: md,
        metadata: { format: 'programme_travail_data_array', totalItems: result.length, contentLength: md.length },
      };
    }

    if (firstItem && typeof firstItem === 'object' && 'output' in firstItem) {
      return {
        content: String(firstItem.output ?? ''),
        metadata: { format: 'array_output', totalItems: result.length },
      };
    }
  }

  // FORMAT 2 & FORMAT 3 & Provider Bridge
  if (result && typeof result === 'object' && !Array.isArray(result)) {
    const obj = result as Record<string, unknown>;
    if (Array.isArray(obj.tables)) {
      const joined = obj.tables
        .map((t) => (t && typeof t === 'object' ? String((t as Record<string, unknown>).markdown ?? '') : ''))
        .filter((s) => s.trim() !== '')
        .join('\n\n---\n\n');
      return { content: joined, metadata: { format: 'tables_array', tablesFound: obj.tables.length } };
    }

    if (typeof obj.output === 'string') {
      return { content: obj.output, metadata: { format: 'direct_output' } };
    }

    if (obj.message && typeof obj.message === 'object' && typeof (obj.message as Record<string, unknown>).content === 'string') {
      const msgContent = (obj.message as Record<string, unknown>).content as string;
      return { content: msgContent, metadata: { format: 'provider_bridge' } };
    }

    if (
      Object.keys(obj).some((k) => {
        const lower = k.toLowerCase();
        return lower.includes('etape') || lower.includes('programme') || isModelisationDesignKey(k);
      })
    ) {
      const md = convertStructuredDataToMarkdown(obj);
      return { content: md, metadata: { format: 'modelisation_design_direct_object', contentLength: md.length } };
    }
  }

  if (Array.isArray(result) && result.length > 0 && result.some((item) => item && typeof item === 'object' && Object.keys(item as Record<string, unknown>).some((k) => isModelisationDesignKey(k)))) {
    const md = convertStructuredDataToMarkdown({ 'Etape mission - Programme': result });
    return { content: md, metadata: { format: 'modelisation_design_direct_array', contentLength: md.length } };
  }

  return {
    content: `\`\`\`json\n${JSON.stringify(result, null, 2)}\n\`\`\``,
    metadata: { format: 'unknown_fallback' },
  };
}

function buildDataAnalystLocalResponse(userMsg: string): { content: string; metadata: Record<string, unknown> } {
  let method = 'random';
  let methodLabel = 'Aléatoire simple';
  let emoji = '🎲';

  if (userMsg.includes('Systématique') || userMsg.includes('systématique')) {
    method = 'systematic';
    methodLabel = 'Systématique';
    emoji = '📏';
  } else if (userMsg.includes('Monétaire') || userMsg.includes('monétaire') || userMsg.includes('MUS') || userMsg.includes('mus')) {
    method = 'monetary';
    methodLabel = 'Monétaire (MUS)';
    emoji = '💰';
  } else if (userMsg.includes('Stratifié') || userMsg.includes('stratifié')) {
    method = 'stratified';
    methodLabel = 'Stratifié';
    emoji = '📊';
  } else if (userMsg.includes('Enregistrements fixes') || userMsg.includes('enregistrements fixes') || userMsg.includes('Enregistrement fixe') || userMsg.includes('enregistrement fixe')) {
    method = 'fixed';
    methodLabel = 'Enregistrements fixes';
    emoji = '📌';
  } else if (userMsg.includes('Avec remise') || userMsg.includes('avec remise')) {
    method = 'with_replacement';
    methodLabel = 'Avec remise';
    emoji = '🔄';
  } else if (userMsg.includes('Calculer taille') || userMsg.includes('calculer taille')) {
    method = 'calculate-size';
    methodLabel = 'Calculer taille échantillon';
    emoji = '📐';
  }

  const nbLignesMatch = userMsg.match(/\[Nb lignes\]\s*=\s*(\d+)/i) || userMsg.match(/Nb lignes\s*[=:]\s*(\d+)/i);
  const sampleSizeHint = nbLignesMatch ? parseInt(nbLignesMatch[1], 10) : null;

  const colonneCibleMatch = userMsg.match(/\[Colonne cible\]\s*=\s*([^[\n]+)/i) || userMsg.match(/Colonne cible\s*[=:]\s*([^[\n]+)/i);
  const colonneCibleHint = colonneCibleMatch ? colonneCibleMatch[1].trim() : null;

  const intervalMatch = userMsg.match(/\[Intervalle\]\s*=\s*(\d+)/i) || userMsg.match(/Intervalle\s*[=:]\s*(\d+)/i);
  const intervalHint = intervalMatch ? parseInt(intervalMatch[1], 10) : null;

  const fixedMatch = userMsg.match(/\[Enregistrements fixes\]\s*=\s*\[([^\]]+)\]/i) || userMsg.match(/Enregistrements fixes\s*[=:]\s*\[([^\]]+)\]/i);
  const fixedRecordsHint = fixedMatch
    ? fixedMatch[1]
        .split(',')
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => !Number.isNaN(n))
    : null;

  let paramsText = '';
  if (method === 'systematic' && intervalHint) {
    paramsText += ` · Intervalle: ${intervalHint}`;
  }
  if (sampleSizeHint) {
    paramsText += ` · ${sampleSizeHint} lignes`;
  }
  if (colonneCibleHint) {
    paramsText += ` · Colonne: ${colonneCibleHint}`;
  }
  if (method === 'fixed' && fixedRecordsHint) {
    paramsText += ` · Indices: [${fixedRecordsHint.join(', ')}]`;
  }

  const content = `| Data analyst |\n|--------------|\n| ${emoji} ${methodLabel}${paramsText} · 📂 Sélectionnez votre fichier Excel... |`;
  return {
    content,
    metadata: {
      format: 'local_data_analyst',
      caseName: 'Case 50',
      routeKey: 'data_analyst_aleatoire_simple',
      method,
      sampleSize: sampleSizeHint,
      interval: intervalHint,
      fixedRecords: fixedRecordsHint,
      monetaryColumn: colonneCibleHint,
    },
  };
}

function detectSoftwareFromMessage(userMessage: string, softwareIdHint?: string): string | null {
  const msg = userMessage;

  if (/template_table_|guide méthodologique|bonnes pratiques|biblioth/i.test(msg)) {
    return 'bibliotheque';
  }
  if (/data\s*analyst/i.test(msg)) {
    return 'e-data-analyst';
  }
  if (/etat\s*fin|liasse\s*syst|liasse\s*association/i.test(msg)) {
    return 'e-syscohada-revise';
  }
  if (/cours\s*cia|question\s*qcm|\bcia\b/i.test(msg)) {
    if (/partie\s*2|part\s*2/i.test(msg)) return 'e-cia-exam-part2';
    if (/partie\s*3|part\s*3/i.test(msg)) return 'e-cia-exam-part3';
    return 'e-cia-exam-part1';
  }
  if (/\[logiciel\]\s*[:=]\s*e-audit plan|plan_audit|e-audit plan/i.test(msg)) {
    return 'e-audit-plan';
  }
  if (/programme_controle_comptes|leadsheet|revue analytique|\/feuille couverture|recos revision|recos contrôle interne|rapport de synthèse cac|règles et méthodes comptables|evaluation des risques|methodo revision/i.test(msg)) {
    return 'e-revision';
  }
  if (/heatmap|cartographie/i.test(msg)) {
    if (softwareIdHint === 'e-audit-pro' || softwareIdHint === 'e-controle' || softwareIdHint === 'e-cartographie') {
      return softwareIdHint;
    }
    if (/\[risques critiques\]/i.test(msg)) return 'e-controle';
    if (/\[cycle\]\s*=/i.test(msg) && !/\[etape précédente\]/i.test(msg)) return 'e-cartographie';
    return 'e-audit-pro';
  }

  if (softwareIdHint && SAAS_SOFTWARES.some((s) => s.id === softwareIdHint)) {
    return softwareIdHint;
  }

  if (/programme de travail|\/frap|table_template|table synthese|table rapport|table suivi_recos|methodo audit|collecte documentaire|questionnaire prise de connaissance|référentiel|couverture|etape de mission|command|\//i.test(msg)) {
    return 'e-audit-pro';
  }

  return null;
}

function getStatusFrenchLabel(status: ClientStatus): string {
  switch (status) {
    case 'autorise':
      return 'Autorisé';
    case 'bloque':
      return 'Bloqué';
    case 'suspendu':
      return 'Suspendu';
    case 'en_attente':
      return 'En attente de validation';
  }
}

function checkClientSubscriptionBeforeN8n(user: StoredUser, userMessage: string, softwareIdHint?: string): { allowed: boolean; tableResponse?: { content: string; metadata: Record<string, unknown> } } {
  if (user.role === 'admin') {
    return { allowed: true };
  }

  const status = getUserStatus(user);
  if (status !== 'autorise') {
    return {
      allowed: false,
      tableResponse: {
        content: `| Abonnement |\n|------------|\n| Accès bloqué (${getStatusFrenchLabel(status)}). Veuillez activer un abonnement ou contacter l'administrateur E-audit. |`,
        metadata: { format: 'subscription_blocked', status },
      },
    };
  }

  const detectedSoftwareId = detectSoftwareFromMessage(userMessage, softwareIdHint);
  if (!detectedSoftwareId) {
    const hasAnyActiveSub = SAAS_SOFTWARES.some((sw) => evaluateSoftwareSecurity(user, sw.id).isActive);
    if (hasAnyActiveSub) {
      return { allowed: true };
    }
    return {
      allowed: false,
      tableResponse: {
        content: '| Abonnement |\n|------------|\n| Aucun abonnement actif trouvé. Veuillez activer un abonnement et renseigner une clé API conforme pour continuer. |',
        metadata: { format: 'subscription_required' },
      },
    };
  }

  const sec = evaluateSoftwareSecurity(user, detectedSoftwareId);
  if (sec.isActive) {
    return { allowed: true };
  }

  const reason = !sec.hasSubscription ? `Aucun abonnement actif trouvé pour ${sec.softwareName}.` : !sec.apiKeyConform ? `Clé API manquante ou non conforme pour ${sec.softwareName}.` : `La période de validité de l'abonnement pour ${sec.softwareName} a expiré ou n'est pas valide.`;

  return {
    allowed: false,
    tableResponse: {
      content: `| Abonnement |\n|------------|\n| ${reason} Veuillez activer un abonnement et renseigner une clé API conforme pour continuer. |`,
      metadata: {
        format: 'subscription_required',
        softwareId: detectedSoftwareId,
        softwareName: sec.softwareName,
        apiKeyConform: sec.apiKeyConform,
        periodValid: sec.periodValid,
      },
    },
  };
}

async function executeWorkflow(user: StoredUser, userMessage: string, workflowType: WorkflowType, attachments?: unknown[], softwareIdHint?: string): Promise<{ content: string; metadata: Record<string, unknown> }> {
  // Checker abonnement / clé API dans claraApiService avant d'envoyer vers n8n
  const subCheck = checkClientSubscriptionBeforeN8n(user, userMessage, softwareIdHint);
  if (!subCheck.allowed && subCheck.tableResponse) {
    return subCheck.tableResponse;
  }

  if (workflowType === 'n8n-multi-workflow') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), N8N_TIMEOUT_MS);

    try {
      const response = await fetch(N8N_MULTI_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: '*/*' },
        body: JSON.stringify({ message: userMessage, options: { timeout: N8N_TIMEOUT_MS } }),
        signal: controller.signal,
      });

      clearTimeout(timer);
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`Provider-Bridge HTTP ${response.status}: ${text.slice(0, 300)}`);
      }

      const json = (await response.json()) as unknown;
      return normalizeN8nResponse(json, N8N_MULTI_ENDPOINT);
    } catch (error) {
      clearTimeout(timer);
      const err = error instanceof Error ? error : new Error(String(error));
      const isTimeout = err.name === 'AbortError';
      return {
        content: isTimeout ? `⏱️ **Timeout Multi-Workflow (5 min)**\n\nL'endpoint \`${N8N_MULTI_ENDPOINT}\` n'a pas répondu dans le délai maximal de 5 minutes.` : `⚠️ **Erreur Provider-Bridge Multi-Workflow**\n\nImpossible de joindre l'endpoint \`${N8N_MULTI_ENDPOINT}\`.\n\n- **Détail**: \`${err.message}\``,
        metadata: { format: 'error', error: err.message },
      };
    }
  }

  // Standard 50-case n8n switch-case router
  const routingInfo = getN8nEndpointWithInfo(userMessage);
  const { endpoint, caseName, routeKey } = routingInfo;

  if (endpoint === SENTINEL_DATABASE) {
    return {
      content: `| Database |\n|----------|\n| [Ouvrir le formulaire Database](${N8N_BASE_URL}/database) |`,
      metadata: { format: 'local_database', caseName, routeKey },
    };
  }

  if (endpoint === SENTINEL_NOTIFICATION) {
    return {
      content: '| Notification |\n|--------------|\n| Merci d’exécuter les commandes prévues dans le « Bouton démarrer » ou le Guide utilisateur. Le cas échéant, se référer à l’éditeur de la suite E-audit. |',
      metadata: { format: 'local_notification', caseName, routeKey },
    };
  }

  if (endpoint === SENTINEL_LEAD_BALANCE) {
    return {
      content: '| Lead_balance |\n|-------------|\n| 📂 Sélectionnez votre fichier Excel... |',
      metadata: { format: 'local_lead_balance', caseName, routeKey },
    };
  }

  if (endpoint === SENTINEL_ETAT_FIN) {
    return {
      content: '| Etat_fin |\n|----------|\n| 📂 Sélectionnez votre fichier Balance Excel... |',
      metadata: { format: 'local_etat_fin', caseName, routeKey },
    };
  }

  if (endpoint === SENTINEL_EDITEUR) {
    return {
      content: '| Editeur |\n|----------|\n| editeur |',
      metadata: { format: 'local_editeur', caseName: 'Case 44', routeKey: 'editeur' },
    };
  }

  if (endpoint === SENTINEL_DATA_ANALYST) {
    return buildDataAnalystLocalResponse(userMessage);
  }

  if (endpoint === SENTINEL_TEMPLATE_TABLE) {
    return {
      content: generateTemplateTable(routeKey),
      metadata: { format: 'local_template_table', caseName, routeKey },
    };
  }

  let requestBody: Record<string, unknown>;
  if (attachments && attachments.length > 0) {
    requestBody = { data: { question: userMessage, attachments } };
  } else if (endpoint.includes('methodo_audit')) {
    requestBody = { output: userMessage };
  } else {
    requestBody = { question: userMessage };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), N8N_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    clearTimeout(timer);
    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 524) {
        return {
          content: `⏱️ **Timeout proxy distant (HTTP 524 — limite Cloudflare de 120 s)**\n\nEndpoint ciblé : \`${endpoint}\`\n\n**Analyse :** Le serveur E-audit autorise désormais jusqu'à **5 minutes (300 s)** d'exécution, mais le proxy Cloudflare de l'hébergeur n8n (\`rpcld.co\`) interrompt toute requête HTTP synchrone dépassant **120 secondes**.\n\n**Détail :** \`HTTP 524${errorText ? ` - ${errorText.slice(0, 260)}` : ''}\`\n\n*Solutions : réduisez le temps d'exécution du workflow n8n sous 120 s (ou renvoyez la réponse plus tôt via un nœud **Respond to Webhook**), ou utilisez une URL n8n directe sans limite Cloudflare 120 s.*`,
          metadata: { format: 'error', endpoint, caseName, routeKey, error: 'HTTP 524 Cloudflare 120s Proxy Read Timeout' },
        };
      }
      throw new Error(`HTTP ${response.status} ${response.statusText}${errorText ? ` - ${errorText.slice(0, 300)}` : ''}`);
    }

    const rawText = await response.text();
    if (!rawText.trim()) {
      return {
        content: `⚠️ Le workflow n8n (\`${endpoint}\`) a renvoyé une réponse vide.`,
        metadata: { format: 'empty', endpoint, caseName, routeKey },
      };
    }

    const parsed = JSON.parse(rawText) as unknown;
    const normalized = normalizeN8nResponse(parsed, endpoint);
    return {
      content: normalized.content,
      metadata: { ...normalized.metadata, endpoint, caseName, routeKey },
    };
  } catch (error) {
    clearTimeout(timer);
    const err = error instanceof Error ? error : new Error(String(error));
    const isTimeout = err.name === 'AbortError';
    return {
      content: isTimeout ? `⏱️ **Timeout n8n (5 min)**: Le workflow (\`${endpoint}\`) n'a pas répondu dans le délai imparti de 5 minutes.` : `🌐 **Erreur de connexion n8n**\n\nEndpoint ciblé : \`${endpoint}\`\n\n**Détail :** \`${err.message}\`\n\n*Astuce : vérifiez que le webhook n8n est actif et accessible depuis ce serveur, ou utilisez le menu **Démarrer** pour envoyer une commande structurée.*`,
      metadata: { format: 'error', endpoint, caseName, routeKey, error: err.message },
    };
  }
}

// ---------------------------------------------------------------------------
// Auth Middleware
// ---------------------------------------------------------------------------

function getTokenFromRequest(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return req.cookies?.eaudit_token as string | undefined;
}

function authenticateMiddleware(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = getTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ success: false, message: 'Authentification requise' });
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { id: string; username: string; role: 'admin' | 'user' };
    const userExists = store.users.find((u) => u.id === decoded.id);
    if (!userExists) {
      res.status(401).json({ success: false, message: 'Session invalide' });
      return;
    }
    req.user = { id: userExists.id, username: userExists.username, role: userExists.role };
    next();
  } catch {
    res.status(401).json({ success: false, message: 'Session expirée' });
  }
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim() === 'https';
  }
  return req.secure;
}

function setAuthCookie(req: Request, res: Response, user: StoredUser, remember?: boolean): string {
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, {
    expiresIn: remember ? '30d' : '24h',
  });
  const secure = isHttpsRequest(req);
  res.cookie('eaudit_token', token, {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    maxAge: (remember ? 30 : 1) * 24 * 60 * 60 * 1000,
  });
  return token;
}

// ---------------------------------------------------------------------------
// Express App Setup
// ---------------------------------------------------------------------------

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url.startsWith('/.netlify/functions/api')) {
      const stripped = req.url.slice('/.netlify/functions/api'.length) || '/';
      req.url = stripped.startsWith('/api') ? stripped : `/api${stripped.startsWith('/') ? stripped : `/${stripped}`}`;
    }
    next();
  });
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { ip: false, xForwardedForHeader: false },
    keyGenerator: (req: Request) => req.ip || (typeof req.headers['x-nf-client-connection-ip'] === 'string' ? req.headers['x-nf-client-connection-ip'] : '') || (typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0].trim() : '') || 'unknown',
  });

  // Health Check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', service: 'e-audit-web', port: PORT, serverless: IS_SERVERLESS_RUNTIME });
  });

  function hasValidAdminPortalToken(req: Request): boolean {
    const adminTokenHeader = req.headers['x-admin-token'];
    if (typeof adminTokenHeader !== 'string' || !adminTokenHeader.trim()) {
      return false;
    }
    try {
      const decoded = jwt.verify(adminTokenHeader.trim(), JWT_SECRET) as { adminPortalUnlocked?: boolean };
      return decoded.adminPortalUnlocked === true;
    } catch {
      return false;
    }
  }

  function requireAdminMiddleware(req: AuthRequest, res: Response, next: NextFunction): void {
    if (!req.user || (req.user.role !== 'admin' && !hasValidAdminPortalToken(req))) {
      res.status(403).json({ success: false, message: 'Accès administrateur requis.' });
      return;
    }
    next();
  }

  // ── Auth Routes ────────────────────────────────────────────────────────────
  app.get('/api/auth/user', (req: Request, res: Response) => {
    const token = getTokenFromRequest(req);
    if (!token) {
      res.status(401).json({ success: false });
      return;
    }
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as { id: string };
      const user = store.users.find((u) => u.id === decoded.id);
      if (!user) {
        res.status(401).json({ success: false });
        return;
      }
      res.json({ success: true, user: sanitizeClientUser(user) });
    } catch {
      res.status(401).json({ success: false });
    }
  });

  app.post('/api/auth/register', authLimiter, async (req: Request, res: Response) => {
    const { username, password, nom, prenom, email } = req.body as {
      username?: string;
      password?: string;
      nom?: string;
      prenom?: string;
      email?: string;
    };
    const cleanEmail = (email || '').trim();
    const cleanUser = (username || cleanEmail || '').trim();
    if (!cleanUser || cleanUser.length < 3) {
      res.status(400).json({ success: false, message: "L'identifiant ou email doit contenir au moins 3 caractères." });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ success: false, message: 'Le mot de passe doit contenir au moins 6 caractères.' });
      return;
    }
    if (store.users.some((u) => u.username.toLowerCase() === cleanUser.toLowerCase() || (cleanEmail && (u.email || '').toLowerCase() === cleanEmail.toLowerCase()))) {
      res.status(409).json({ success: false, message: 'Cet identifiant ou email existe déjà.' });
      return;
    }

    const regMode = getRegistrationMode();
    const initialStatus: ClientStatus = regMode === 'cas2' ? 'en_attente' : 'autorise';

    const newUser: StoredUser = {
      id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      username: cleanUser,
      nom: (nom || '').trim(),
      prenom: (prenom || '').trim(),
      email: cleanEmail || (cleanUser.includes('@') ? cleanUser : ''),
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'user',
      status: initialStatus,
      subscriptions: [],
      clientApiKeys: {},
      createdAt: Date.now(),
    };
    store.users.push(newUser);
    await saveStoreAsync();
    const token = setAuthCookie(req, res, newUser, true);

    res.status(201).json({
      success: true,
      token,
      user: sanitizeClientUser(newUser),
    });
  });

  app.post('/api/auth/login', authLimiter, (req: Request, res: Response) => {
    const { username, password, remember } = req.body as { username?: string; password?: string; remember?: boolean };
    const cleanUser = (username || '').trim();
    if (!cleanUser || !password) {
      res.status(400).json({ success: false, message: 'Veuillez remplir tous les champs.' });
      return;
    }

    const found = store.users.find((u) => u.username.toLowerCase() === cleanUser.toLowerCase() || ((u.email || '').trim().toLowerCase() === cleanUser.toLowerCase() && cleanUser.includes('@')));
    if (!found || !bcrypt.compareSync(password, found.passwordHash)) {
      res.status(401).json({ success: false, message: 'Identifiants invalides.' });
      return;
    }

    const token = setAuthCookie(req, res, found, remember);
    res.json({
      success: true,
      token,
      user: sanitizeClientUser(found),
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const secure = isHttpsRequest(req);
    res.clearCookie('eaudit_token', {
      httpOnly: true,
      sameSite: secure ? 'none' : 'lax',
      secure,
    });
    res.json({ success: true });
  });

  app.post('/api/auth/admin-access', authLimiter, (req: Request, res: Response) => {
    const { password } = req.body as { password?: string };
    if ((password || '').trim() !== ADMIN_PORTAL_PASSCODE) {
      res.status(401).json({ success: false, message: 'Mot de passe administrateur incorrect.' });
      return;
    }

    ensureDefaultAdmin();
    const adminUser = store.users.find((u) => u.username.toUpperCase() === 'OHADA') || store.users.find((u) => u.role === 'admin');
    if (!adminUser) {
      res.status(500).json({ success: false, message: 'Compte administrateur introuvable.' });
      return;
    }

    const token = setAuthCookie(req, res, adminUser, false);
    const adminToken = jwt.sign({ adminPortalUnlocked: true }, JWT_SECRET, { expiresIn: '12h' });
    res.json({
      success: true,
      token,
      adminToken,
      user: sanitizeClientUser(adminUser),
    });
  });

  // ── Client Subscriptions & Front-End API Keys ──────────────────────────────
  app.get('/api/client/subscriptions', authenticateMiddleware, (req: AuthRequest, res: Response) => {
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) {
      res.status(404).json({ success: false, message: 'Utilisateur introuvable' });
      return;
    }
    res.json({
      success: true,
      softwares: SAAS_SOFTWARES,
      user: sanitizeClientUser(user),
    });
  });

  app.put('/api/client/api-keys', authenticateMiddleware, async (req: AuthRequest, res: Response) => {
    const user = store.users.find((u) => u.id === req.user!.id);
    if (!user) {
      res.status(404).json({ success: false, message: 'Utilisateur introuvable' });
      return;
    }

    const { softwareId, apiKey, apiKeys } = req.body as {
      softwareId?: string;
      apiKey?: string;
      apiKeys?: Record<string, string>;
    };

    if (!user.clientApiKeys) {
      user.clientApiKeys = {};
    }

    if (apiKeys && typeof apiKeys === 'object') {
      for (const [swId, rawKey] of Object.entries(apiKeys)) {
        if (!SAAS_SOFTWARES.some((s) => s.id === swId)) continue;
        const normalized = normalizeApiKey(rawKey);
        if (normalized && !API_KEY_REGEX.test(normalized)) {
          res.status(400).json({ success: false, message: `Format de clé API invalide pour ${swId}. Format attendu : 4 lettres + "-" + 4 chiffres (ex: ZRAT-3427).` });
          return;
        }
        user.clientApiKeys[swId] = normalized;
      }
    } else if (softwareId) {
      if (!SAAS_SOFTWARES.some((s) => s.id === softwareId)) {
        res.status(400).json({ success: false, message: 'Logiciel inconnu.' });
        return;
      }
      const normalized = normalizeApiKey(apiKey);
      if (normalized && !API_KEY_REGEX.test(normalized)) {
        res.status(400).json({ success: false, message: 'Format de clé API invalide. Format attendu : 4 lettres + "-" + 4 chiffres (ex: ZRAT-3427).' });
        return;
      }
      user.clientApiKeys[softwareId] = normalized;
    }

    await saveStoreAsync();
    res.json({
      success: true,
      softwares: SAAS_SOFTWARES,
      user: sanitizeClientUser(user),
    });
  });

  // ── Admin SaaS Management Routes (Composant ADMIN & CLIENT - Back end) ─────
  app.post('/api/admin/unlock', authenticateMiddleware, authLimiter, (req: AuthRequest, res: Response) => {
    const { password } = req.body as { password?: string };
    if ((password || '').trim() !== ADMIN_PORTAL_PASSCODE) {
      res.status(401).json({ success: false, message: 'Mot de passe administrateur incorrect.' });
      return;
    }
    const adminToken = jwt.sign({ adminPortalUnlocked: true, unlockedBy: req.user!.id }, JWT_SECRET, { expiresIn: '12h' });
    res.json({ success: true, adminToken });
  });

  app.get('/api/admin/overview', authenticateMiddleware, requireAdminMiddleware, (_req: AuthRequest, res: Response) => {
    const clients = store.users
      .filter((u) => u.role !== 'admin')
      .map((client, idx) => {
        const subs = (client.subscriptions || []).map((sub, subIdx) => {
          const sec = evaluateSoftwareSecurity(client, sub.softwareId);
          return {
            no: subIdx + 1,
            id: sub.id,
            softwareId: sub.softwareId,
            softwareName: sub.softwareName || sec.softwareName,
            debutAbonnement: sub.debutAbonnement,
            finAbonnement: sub.finAbonnement,
            apiKey: sub.apiKey,
            clientApiKey: sec.clientApiKey,
            apiKeyConform: sec.apiKeyConform,
            periodValid: sec.periodValid,
            daysRemaining: sec.daysRemaining,
            isActive: sec.isActive,
          };
        });
        return {
          no: idx + 1,
          id: client.id,
          username: client.username,
          nom: client.nom || '',
          prenom: client.prenom || '',
          email: client.email || '',
          status: getUserStatus(client),
          createdAt: client.createdAt,
          subscriptions: subs,
        };
      });

    res.json({
      success: true,
      registrationMode: getRegistrationMode(),
      softwares: SAAS_SOFTWARES,
      clients,
    });
  });

  app.put('/api/admin/settings', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const { registrationMode } = req.body as { registrationMode?: RegistrationMode };
    if (registrationMode !== 'cas1' && registrationMode !== 'cas2') {
      res.status(400).json({ success: false, message: 'Mode d’inscription invalide (cas1 ou cas2).' });
      return;
    }
    store.settings = { registrationMode };
    await saveStoreAsync();
    res.json({ success: true, registrationMode });
  });

  app.post('/api/admin/clients', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const { nom, prenom, email, username, password, status } = req.body as {
      nom?: string;
      prenom?: string;
      email?: string;
      username?: string;
      password?: string;
      status?: ClientStatus;
    };
    const cleanEmail = (email || '').trim();
    const cleanUser = (username || cleanEmail || '').trim();
    if (!cleanUser || cleanUser.length < 3) {
      res.status(400).json({ success: false, message: "L'identifiant ou email doit contenir au moins 3 caractères." });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ success: false, message: 'Le mot de passe doit contenir au moins 6 caractères.' });
      return;
    }
    if (store.users.some((u) => u.username.toLowerCase() === cleanUser.toLowerCase())) {
      res.status(409).json({ success: false, message: 'Ce compte client existe déjà.' });
      return;
    }

    const validStatuses: ClientStatus[] = ['autorise', 'bloque', 'suspendu', 'en_attente'];
    const clientStatus: ClientStatus = status && validStatuses.includes(status) ? status : 'autorise';

    const newClient: StoredUser = {
      id: `user_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      username: cleanUser,
      nom: (nom || '').trim(),
      prenom: (prenom || '').trim(),
      email: cleanEmail,
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'user',
      status: clientStatus,
      subscriptions: [],
      clientApiKeys: {},
      createdAt: Date.now(),
    };
    store.users.push(newClient);
    await saveStoreAsync();
    res.status(201).json({ success: true, clientId: newClient.id });
  });

  app.patch('/api/admin/clients/bulk-status', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const { userIds, status } = req.body as { userIds?: string[]; status?: ClientStatus };
    const validStatuses: ClientStatus[] = ['autorise', 'bloque', 'suspendu', 'en_attente'];
    if (!Array.isArray(userIds) || userIds.length === 0) {
      res.status(400).json({ success: false, message: 'Veuillez sélectionner au moins un client.' });
      return;
    }
    if (!status || !validStatuses.includes(status)) {
      res.status(400).json({ success: false, message: 'Statut invalide.' });
      return;
    }

    const idSet = new Set(userIds);
    let updatedCount = 0;
    for (const user of store.users) {
      if (user.role !== 'admin' && idSet.has(user.id)) {
        user.status = status;
        updatedCount += 1;
      }
    }

    if (updatedCount === 0) {
      res.status(404).json({ success: false, message: 'Aucun client correspondant trouvé.' });
      return;
    }

    await saveStoreAsync();
    res.json({ success: true, updatedCount, status });
  });

  app.post('/api/admin/clients/bulk-subscriptions', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const { userIds, softwareId, debutAbonnement, finAbonnement, apiKey } = req.body as {
      userIds?: string[];
      softwareId?: string;
      debutAbonnement?: string;
      finAbonnement?: string;
      apiKey?: string;
    };

    if (!Array.isArray(userIds) || userIds.length === 0) {
      res.status(400).json({ success: false, message: 'Veuillez sélectionner au moins un client.' });
      return;
    }

    const sw = SAAS_SOFTWARES.find((s) => s.id === softwareId);
    if (!sw) {
      res.status(400).json({ success: false, message: 'Logiciel invalide.' });
      return;
    }

    const debut = (debutAbonnement || '').trim();
    const fin = (finAbonnement || '').trim();
    const startMs = parseDateBoundsMs(debut, false);
    const endMs = parseDateBoundsMs(fin, true);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ success: false, message: 'Les dates d’abonnement sont invalides (fin doit être postérieure au début).' });
      return;
    }

    const normalizedProvidedKey = normalizeApiKey(apiKey);
    if (normalizedProvidedKey && !API_KEY_REGEX.test(normalizedProvidedKey)) {
      res.status(400).json({ success: false, message: 'Format de clé API invalide. Exemple attendu : ZRAT-3427 (4 lettres + "-" + 4 chiffres).' });
      return;
    }

    const idSet = new Set(userIds);
    let updatedCount = 0;
    for (const client of store.users) {
      if (client.role !== 'admin' && idSet.has(client.id)) {
        if (!client.subscriptions) client.subscriptions = [];
        const assignedKey = normalizedProvidedKey || generateApiKey();
        const existing = client.subscriptions.find((s) => s.softwareId === sw.id);
        if (existing) {
          existing.debutAbonnement = debut;
          existing.finAbonnement = fin;
          existing.apiKey = assignedKey;
        } else {
          client.subscriptions.push({
            id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            softwareId: sw.id,
            softwareName: sw.name,
            debutAbonnement: debut,
            finAbonnement: fin,
            apiKey: assignedKey,
          });
        }
        updatedCount += 1;
      }
    }

    if (updatedCount === 0) {
      res.status(404).json({ success: false, message: 'Aucun client correspondant trouvé.' });
      return;
    }

    await saveStoreAsync();
    res.status(201).json({ success: true, updatedCount });
  });

  app.patch('/api/admin/clients/:userId/status', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const client = store.users.find((u) => u.id === req.params.userId && u.role !== 'admin');
    if (!client) {
      res.status(404).json({ success: false, message: 'Client introuvable.' });
      return;
    }
    const { status } = req.body as { status?: ClientStatus };
    const validStatuses: ClientStatus[] = ['autorise', 'bloque', 'suspendu', 'en_attente'];
    if (!status || !validStatuses.includes(status)) {
      res.status(400).json({ success: false, message: 'Statut invalide.' });
      return;
    }
    client.status = status;
    await saveStoreAsync();
    res.json({ success: true, status });
  });

  app.patch('/api/admin/clients/:userId/password', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const client = store.users.find((u) => u.id === req.params.userId && u.role !== 'admin');
    if (!client) {
      res.status(404).json({ success: false, message: 'Client introuvable.' });
      return;
    }
    const { password } = req.body as { password?: string };
    if (!password || password.length < 6) {
      res.status(400).json({ success: false, message: 'Le nouveau mot de passe doit contenir au moins 6 caractères.' });
      return;
    }
    client.passwordHash = bcrypt.hashSync(password, 10);
    await saveStoreAsync();
    res.json({ success: true });
  });

  app.post('/api/admin/clients/:userId/subscriptions', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const client = store.users.find((u) => u.id === req.params.userId && u.role !== 'admin');
    if (!client) {
      res.status(404).json({ success: false, message: 'Client introuvable.' });
      return;
    }
    const { softwareId, debutAbonnement, finAbonnement, apiKey } = req.body as {
      softwareId?: string;
      debutAbonnement?: string;
      finAbonnement?: string;
      apiKey?: string;
    };

    const sw = SAAS_SOFTWARES.find((s) => s.id === softwareId);
    if (!sw) {
      res.status(400).json({ success: false, message: 'Logiciel invalide.' });
      return;
    }

    const debut = (debutAbonnement || '').trim();
    const fin = (finAbonnement || '').trim();
    const startMs = parseDateBoundsMs(debut, false);
    const endMs = parseDateBoundsMs(fin, true);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ success: false, message: 'Les dates d’abonnement sont invalides (fin doit être postérieure au début).' });
      return;
    }

    const cleanKey = normalizeApiKey(apiKey) || generateApiKey();
    if (!API_KEY_REGEX.test(cleanKey)) {
      res.status(400).json({ success: false, message: 'Format de clé API invalide. Exemple attendu : ZRAT-3427 (4 lettres + "-" + 4 chiffres).' });
      return;
    }

    if (!client.subscriptions) client.subscriptions = [];
    const existing = client.subscriptions.find((s) => s.softwareId === sw.id);
    if (existing) {
      existing.debutAbonnement = debut;
      existing.finAbonnement = fin;
      existing.apiKey = cleanKey;
    } else {
      client.subscriptions.push({
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        softwareId: sw.id,
        softwareName: sw.name,
        debutAbonnement: debut,
        finAbonnement: fin,
        apiKey: cleanKey,
      });
    }

    await saveStoreAsync();
    res.status(201).json({ success: true });
  });

  app.put('/api/admin/clients/:userId/subscriptions/:subId', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const client = store.users.find((u) => u.id === req.params.userId && u.role !== 'admin');
    if (!client) {
      res.status(404).json({ success: false, message: 'Client introuvable.' });
      return;
    }
    const sub = (client.subscriptions || []).find((s) => s.id === req.params.subId);
    if (!sub) {
      res.status(404).json({ success: false, message: 'Abonnement introuvable.' });
      return;
    }

    const { debutAbonnement, finAbonnement, apiKey } = req.body as {
      debutAbonnement?: string;
      finAbonnement?: string;
      apiKey?: string;
    };

    const debut = (debutAbonnement || sub.debutAbonnement).trim();
    const fin = (finAbonnement || sub.finAbonnement).trim();
    const startMs = parseDateBoundsMs(debut, false);
    const endMs = parseDateBoundsMs(fin, true);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      res.status(400).json({ success: false, message: 'Dates invalides.' });
      return;
    }

    const cleanKey = apiKey !== undefined ? normalizeApiKey(apiKey) : sub.apiKey;
    if (!API_KEY_REGEX.test(cleanKey)) {
      res.status(400).json({ success: false, message: 'Format de clé API invalide. Exemple : ZRAT-3427.' });
      return;
    }

    sub.debutAbonnement = debut;
    sub.finAbonnement = fin;
    sub.apiKey = cleanKey;

    await saveStoreAsync();
    res.json({ success: true });
  });

  app.delete('/api/admin/clients/:userId/subscriptions/:subId', authenticateMiddleware, requireAdminMiddleware, async (req: AuthRequest, res: Response) => {
    const client = store.users.find((u) => u.id === req.params.userId && u.role !== 'admin');
    if (!client) {
      res.status(404).json({ success: false, message: 'Client introuvable.' });
      return;
    }
    client.subscriptions = (client.subscriptions || []).filter((s) => s.id !== req.params.subId);
    await saveStoreAsync();
    res.json({ success: true });
  });

  // ── Isolated Conversations & Messages Routes ───────────────────────────────
  app.get('/api/conversations', authenticateMiddleware, (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const list = store.conversations.filter((c) => c.userId === userId).sort((a, b) => b.updatedAt - a.updatedAt);
    res.json({ success: true, conversations: list });
  });

  app.post('/api/conversations', authenticateMiddleware, async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const { name, type } = req.body as { name?: string; type?: WorkflowType };
    const now = Date.now();
    const conv: StoredConversation = {
      id: `conv_${now}_${Math.random().toString(36).slice(2, 7)}`,
      userId,
      name: (name || 'Nouvelle mission E-audit').trim().slice(0, 120),
      type: type === 'n8n-multi-workflow' ? 'n8n-multi-workflow' : 'n8n',
      createdAt: now,
      updatedAt: now,
    };
    store.conversations.push(conv);
    await saveStoreAsync();
    res.status(201).json({ success: true, conversation: conv });
  });

  app.get('/api/conversations/:id', authenticateMiddleware, (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const conv = store.conversations.find((c) => c.id === req.params.id && c.userId === userId);
    if (!conv) {
      res.status(404).json({ success: false, message: 'Conversation introuvable' });
      return;
    }
    const messages = store.messages.filter((m) => m.conversationId === conv.id && m.userId === userId).sort((a, b) => a.createdAt - b.createdAt);
    res.json({ success: true, conversation: conv, messages });
  });

  app.delete('/api/conversations/:id', authenticateMiddleware, async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const idx = store.conversations.findIndex((c) => c.id === req.params.id && c.userId === userId);
    if (idx === -1) {
      res.status(404).json({ success: false, message: 'Conversation introuvable' });
      return;
    }
    store.conversations.splice(idx, 1);
    store.messages = store.messages.filter((m) => !(m.conversationId === req.params.id && m.userId === userId));
    await saveStoreAsync();
    res.json({ success: true });
  });

  app.patch('/api/conversations/:id/messages/:messageId', authenticateMiddleware, async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const { content, metadataPatch } = req.body as { content?: string; metadataPatch?: Record<string, unknown> };
    const msg = store.messages.find((m) => m.id === req.params.messageId && m.conversationId === req.params.id && m.userId === userId);
    if (!msg) {
      res.status(404).json({ success: false, message: 'Message introuvable' });
      return;
    }
    let changed = false;
    if (typeof content === 'string') {
      msg.content = content;
      changed = true;
    }
    if (metadataPatch && typeof metadataPatch === 'object' && !Array.isArray(metadataPatch)) {
      const existingMeta = msg.metadata && typeof msg.metadata === 'object' ? msg.metadata : {};
      const nextMeta: Record<string, unknown> = { ...existingMeta };
      for (const [key, val] of Object.entries(metadataPatch)) {
        if (key === 'consoData' && val && typeof val === 'object' && !Array.isArray(val)) {
          const prevConso = existingMeta.consoData && typeof existingMeta.consoData === 'object' ? (existingMeta.consoData as Record<string, unknown>) : {};
          nextMeta.consoData = { ...prevConso, ...(val as Record<string, unknown>) };
        } else {
          nextMeta[key] = val;
        }
      }
      msg.metadata = nextMeta;
      changed = true;
    }
    if (changed) {
      await saveStoreAsync();
    }
    res.json({ success: true, message: msg });
  });

  interface WorkflowJob {
    id: string;
    userId: string;
    conversationId: string;
    status: 'pending' | 'completed';
    userMessage: StoredMessage;
    assistantMessage?: StoredMessage;
    conversation: StoredConversation;
    createdAt: number;
    finishedAt?: number;
  }

  const workflowJobs = new Map<string, WorkflowJob>();

  function pruneOldWorkflowJobs(): void {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const [jobId, job] of workflowJobs.entries()) {
      if (job.finishedAt && job.finishedAt < cutoff) {
        workflowJobs.delete(jobId);
      }
    }
  }

  app.get('/api/conversations/:id/jobs/:jobId', authenticateMiddleware, (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const convId = String(req.params.id);
    const jobIdParam = String(req.params.jobId);
    const job = workflowJobs.get(jobIdParam);
    if (!job || job.userId !== userId || job.conversationId !== convId) {
      res.status(404).json({ success: false, message: 'Tâche introuvable' });
      return;
    }
    res.json({
      success: true,
      status: job.status,
      userMessage: job.userMessage,
      assistantMessage: job.assistantMessage,
      conversation: job.conversation,
    });
  });

  app.post('/api/conversations/:id/send', authenticateMiddleware, async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const currentUser = store.users.find((u) => u.id === userId);
    if (!currentUser) {
      res.status(401).json({ success: false, message: 'Utilisateur introuvable' });
      return;
    }

    const convId = String(req.params.id);
    const conv = store.conversations.find((c) => c.id === convId && c.userId === userId);
    if (!conv) {
      res.status(404).json({ success: false, message: 'Conversation introuvable' });
      return;
    }

    const { content, attachments, softwareId } = req.body as { content?: string; attachments?: unknown[]; softwareId?: string };
    const trimmed = (content || '').trim();
    if (!trimmed) {
      res.status(400).json({ success: false, message: 'Le message est vide' });
      return;
    }

    const userMsg: StoredMessage = {
      id: `msg_${Date.now()}_u_${Math.random().toString(36).slice(2, 6)}`,
      conversationId: conv.id,
      userId,
      role: 'user',
      content: trimmed,
      createdAt: Date.now(),
    };
    store.messages.push(userMsg);

    // Update conversation title if it's still generic
    if (conv.name === 'Nouvelle mission E-audit' || conv.name === 'New Conversation') {
      const firstLine = trimmed.split('\n')[0].replace(/^-\s*/, '').slice(0, 60);
      conv.name = firstLine || conv.name;
    }
    conv.updatedAt = Date.now();
    await saveStoreAsync();

    if (IS_SERVERLESS_RUNTIME) {
      const result = await executeWorkflow(currentUser, trimmed, conv.type, attachments, softwareId);
      const assistantMsg: StoredMessage = {
        id: `msg_${Date.now()}_a_${Math.random().toString(36).slice(2, 6)}`,
        conversationId: conv.id,
        userId,
        role: 'assistant',
        content: result.content,
        metadata: result.metadata,
        createdAt: Date.now(),
      };
      store.messages.push(assistantMsg);
      conv.updatedAt = Date.now();
      await saveStoreAsync();
      res.json({
        success: true,
        pending: false,
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        conversation: conv,
      });
      return;
    }

    pruneOldWorkflowJobs();
    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const job: WorkflowJob = {
      id: jobId,
      userId,
      conversationId: conv.id,
      status: 'pending',
      userMessage: userMsg,
      conversation: conv,
      createdAt: Date.now(),
    };
    workflowJobs.set(jobId, job);

    const executionPromise = executeWorkflow(currentUser, trimmed, conv.type, attachments, softwareId).then(async (result) => {
      const assistantMsg: StoredMessage = {
        id: `msg_${Date.now()}_a_${Math.random().toString(36).slice(2, 6)}`,
        conversationId: conv.id,
        userId,
        role: 'assistant',
        content: result.content,
        metadata: result.metadata,
        createdAt: Date.now(),
      };
      store.messages.push(assistantMsg);
      conv.updatedAt = Date.now();
      await saveStoreAsync();

      job.status = 'completed';
      job.assistantMessage = assistantMsg;
      job.conversation = conv;
      job.finishedAt = Date.now();
      return assistantMsg;
    });

    const raceOutcome = await Promise.race([executionPromise.then((assistantMsg) => ({ done: true as const, assistantMsg })), new Promise<{ done: false }>((resolve) => setTimeout(() => resolve({ done: false }), 2000))]);

    if (raceOutcome.done) {
      res.json({
        success: true,
        pending: false,
        jobId,
        userMessage: userMsg,
        assistantMessage: raceOutcome.assistantMsg,
        conversation: conv,
      });
      return;
    }

    res.status(202).json({
      success: true,
      pending: true,
      jobId,
      userMessage: userMsg,
      conversation: conv,
    });
  });

  registerMissionStepImportExportRoutes(app, authenticateMiddleware);

  return app;
}

async function createServer(): Promise<void> {
  await ensureStoreLoaded();
  const app = createApiApp();

  // Vite / Static Frontend Serving
  if (process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = (await import(/* @vite-ignore */ vitePkg)) as typeof import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(CURRENT_DIRNAME, 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, HOST, () => {
    console.log(`🚀 E-audit Web Server running on http://${HOST}:${PORT} (timeout n8n: ${N8N_TIMEOUT_MS / 1000}s)`);
  });
  httpServer.timeout = N8N_TIMEOUT_MS + 15_000;
  httpServer.requestTimeout = N8N_TIMEOUT_MS + 15_000;
  httpServer.headersTimeout = N8N_TIMEOUT_MS + 20_000;
  httpServer.keepAliveTimeout = 65_000;
}

if (!IS_SERVERLESS_RUNTIME) {
  void createServer();
}
