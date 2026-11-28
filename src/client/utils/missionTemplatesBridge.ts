import { chatApi } from '../api';
import type { ClientUser, StoredConversation, StoredMessage } from '../types';
import type { WorkflowTreeNode } from '../types/workflow';
import { getStepDocumentFromSqlite, importMissionStepFromDocFile, importMissionStepFromDocReportFile, importMissionStepFromExcelFile, loadEAuditSqliteDb } from './eAuditSqliteStore';
import { exportMissionStepToDoc } from './missionStepDocExporter';
import { exportMissionStepReportToDoc } from './missionStepDocReportExporter';
import { exportMissionStepToExcel } from './missionStepExcelExporter';
import { extractParsedTablesFromMessageElement, renderParsedDocumentToMessageContent, renderParsedTablesToMessageContent } from './missionStepsFormatData';
import { findMessageContainer, getMessageIdFromContainer } from './tablePersistence';

export type TemplateFormatKind = 'word-tables' | 'word-report' | 'excel';
export type TemplateDesignModeKind = 'with-design' | 'without-design';

export interface TemplateExportOutcome {
  filename: string;
  tableCount: number;
  blockCount?: number;
}

export interface TemplateImportOutcome {
  fileName: string;
  tableCount: number;
  blockCount?: number;
  messageId?: string;
}

export interface EAuditMissionTemplatesAPI {
  isStepLocked: (targetTable?: HTMLTableElement | null) => boolean;
  exportFromTable: (targetTable: HTMLTableElement | null, format: TemplateFormatKind, designMode: TemplateDesignModeKind) => Promise<TemplateExportOutcome>;
  importToTable: (targetTable: HTMLTableElement | null, file: File, format: TemplateFormatKind, designMode: TemplateDesignModeKind) => Promise<TemplateImportOutcome>;
}

interface MissionTemplatesBridgeDeps {
  getUser: () => ClientUser | null;
  getActiveConvId: () => string | null;
  getConversations: () => StoredConversation[];
  getMessages: () => StoredMessage[];
  replaceMessageContent: (messageId: string, newContent: string, metadataPatch?: Record<string, unknown>) => void;
}

function buildSessionIdentity(user: ClientUser | null): { client: string; userSignature: string; userId: string } {
  if (!user) {
    return { client: 'E-audit Client', userSignature: 'OHA', userId: 'user_admin_oha' };
  }
  const fullName = `${user.prenom || ''} ${user.nom || ''}`.trim() || user.username || 'E-audit Client';
  const sigSource = (user.username || fullName).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return {
    client: fullName,
    userSignature: (sigSource.slice(0, 3) || 'OHA').padEnd(3, 'A'),
    userId: user.id || 'user_admin_oha',
  };
}

function resolveTargetContext(
  targetTable: HTMLTableElement | null | undefined,
  deps: MissionTemplatesBridgeDeps
): {
  container: HTMLElement | null;
  message: StoredMessage | null;
  conversationId: string;
  node: WorkflowTreeNode;
  locked: boolean;
} {
  const messages = deps.getMessages();
  const conversations = deps.getConversations();
  const activeConvId = deps.getActiveConvId();

  const container = targetTable ? findMessageContainer(targetTable) : null;
  const domMessageId = getMessageIdFromContainer(container);

  let message = domMessageId ? messages.find((m) => m.id === domMessageId) || null : null;
  if (!message) {
    const assistantMessages = messages.filter((m) => m.role === 'assistant');
    message = assistantMessages[assistantMessages.length - 1] || messages[messages.length - 1] || null;
  }

  const conversationId = activeConvId || message?.conversationId || 'conv_tres_2026_mission';
  const activeConv = conversations.find((c) => c.id === conversationId) || null;

  const rawLabel = (typeof message?.metadata?.caseName === 'string' && message.metadata.caseName.trim()) || activeConv?.name || 'Étape de mission';
  const stepKey = (typeof message?.metadata?.routeKey === 'string' && message.metadata.routeKey.trim()) || (typeof message?.metadata?.format === 'string' && message.metadata.format.trim()) || 'etape-mission';

  const nodeId = message?.id || conversationId;
  const locked = Boolean(targetTable?.closest('[data-step-locked="true"]') || container?.getAttribute('data-step-locked') === 'true' || document.body.dataset.stepLocked === 'true' || message?.metadata?.locked === true);

  const node: WorkflowTreeNode = {
    id: nodeId,
    label: rawLabel,
    stepKey,
    sqliteMessageId: message?.id || nodeId,
    sqliteConversationId: conversationId,
    locked,
  };

  return {
    container,
    message,
    conversationId,
    node,
    locked,
  };
}

export function registerMissionTemplatesBridge(deps: MissionTemplatesBridgeDeps): () => void {
  const api: EAuditMissionTemplatesAPI = {
    isStepLocked: (targetTable) => {
      return resolveTargetContext(targetTable, deps).locked;
    },

    exportFromTable: async (targetTable, format, designMode) => {
      const { container, node } = resolveTargetContext(targetTable, deps);
      const session = buildSessionIdentity(deps.getUser());
      const tables = extractParsedTablesFromMessageElement(container, targetTable);

      if (tables.length === 0) {
        throw new Error('Aucun tableau détecté dans cette étape à exporter.');
      }

      if (format === 'word-tables') {
        const res = exportMissionStepToDoc({
          node,
          tables,
          session: { client: session.client, userSignature: session.userSignature },
          designMode,
        });
        return { filename: res.filename, tableCount: res.tableCount };
      }

      if (format === 'word-report') {
        const sqliteDb = loadEAuditSqliteDb({ client: session.client });
        const savedDoc = getStepDocumentFromSqlite(sqliteDb, node);
        const res = exportMissionStepReportToDoc({
          node,
          tables,
          document: savedDoc,
          session: { client: session.client, userSignature: session.userSignature },
          designMode,
        });
        return { filename: res.filename, tableCount: res.tableCount, blockCount: res.blockCount };
      }

      const res = await exportMissionStepToExcel({
        node,
        tables,
        session: { client: session.client, userSignature: session.userSignature },
        designMode,
      });
      return { filename: res.filename, tableCount: res.tableCount };
    },

    importToTable: async (targetTable, file, format, designMode) => {
      const ctx = resolveTargetContext(targetTable, deps);
      if (ctx.locked) {
        throw new Error('Cette étape est verrouillée : importation désactivée.');
      }

      const session = buildSessionIdentity(deps.getUser());
      const result = format === 'word-tables' ? await importMissionStepFromDocFile(file, ctx.node, session.client, session.userId, { designMode }) : format === 'word-report' ? await importMissionStepFromDocReportFile(file, ctx.node, session.client, session.userId, { designMode }) : await importMissionStepFromExcelFile(file, ctx.node, session.client, session.userId, { designMode });

      const nextContent = format === 'word-report' && result.document ? renderParsedDocumentToMessageContent(result.document, result.tables) : renderParsedTablesToMessageContent(result.tables, { includeTitles: true });

      if (ctx.message && ctx.conversationId) {
        const metadataPatch: Record<string, unknown> = {
          importedFileName: file.name,
          importedFormat: format,
          importedDesignMode: designMode,
          importedAt: Date.now(),
        };
        deps.replaceMessageContent(ctx.message.id, nextContent, metadataPatch);
        await chatApi.patchMessage(ctx.conversationId, ctx.message.id, {
          content: nextContent,
          metadataPatch,
        });

        window.setTimeout(() => {
          window.dispatchEvent(new Event('claraverse:sync:ready'));
          document.dispatchEvent(new CustomEvent('claraverse:request:rescan'));
        }, 120);
      }

      return {
        fileName: file.name,
        tableCount: result.tables.length,
        blockCount: result.document?.blocks.length,
        messageId: ctx.message?.id,
      };
    },
  };

  window.eauditMissionTemplatesAPI = api;

  return () => {
    if (window.eauditMissionTemplatesAPI === api) {
      delete window.eauditMissionTemplatesAPI;
    }
  };
}
