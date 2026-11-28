import type { Express, Request, RequestHandler, Response } from 'express';
import type { MissionStepDocumentData } from '../src/client/types/missionStepDocument';
import type { DesignModelingPresetId } from '../src/client/types/tableDesign';
import type { ParsedBaseTable } from '../src/client/utils/missionStepsFormatData';
import { parseDocFileToMissionTables } from './docMissionStepParser';
import { parseDocReportFileToMissionStep } from './docReportMissionStepParser';
import { parseExcelFileToMissionTables } from './excelMissionStepParser';
import { listPersistedStepTablesFromServerSqlite, saveStepTablesToServerSqlite } from './sqliteMissionStore';

interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    username: string;
    role: 'admin' | 'user';
  };
}

const MAX_DECODED_BYTES = 20 * 1024 * 1024;

function decodeBase64Upload(fileBase64: string): Buffer {
  const cleanBase64 = fileBase64.includes(',') ? fileBase64.split(',').pop() || '' : fileBase64;
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length > MAX_DECODED_BYTES) {
    throw new Error('Fichier trop volumineux (limite maximale : 20 Mo).');
  }
  return buffer;
}

export function registerMissionStepImportExportRoutes(app: Express, authenticateMiddleware: RequestHandler): void {
  app.get('/api/mission-steps/sqlite', authenticateMiddleware, (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user?.role === 'admin' ? undefined : req.user?.id;
      const records = listPersistedStepTablesFromServerSqlite(userId);
      res.json({ records });
    } catch (err) {
      console.error('[sqlite] Failed to read mission steps:', err);
      res.status(500).json({ error: 'Erreur lecture base SQLite aionui.db' });
    }
  });

  app.put('/api/mission-steps/sqlite/:nodeId', authenticateMiddleware, (req: AuthenticatedRequest, res: Response) => {
    const nodeId = decodeURIComponent(String(req.params.nodeId || '')).slice(0, 200);
    const body = req.body as {
      stepLabel?: string;
      conversationId?: string;
      messageId?: string;
      tables?: ParsedBaseTable[];
      document?: MissionStepDocumentData | null;
      sourceFile?: string | null;
      parserEngine?: string | null;
      action?: string;
    };
    if (!nodeId || !Array.isArray(body?.tables)) {
      res.status(400).json({ error: 'Paramètres invalides pour sauvegarde SQLite' });
      return;
    }
    try {
      const scopedUserId = req.user?.id || 'user_admin_oha';
      const scopedNodeId = req.user?.role === 'admin' || nodeId.startsWith(`${scopedUserId}:`) ? nodeId : `${scopedUserId}:${nodeId}`;
      const record = saveStepTablesToServerSqlite({
        nodeId: scopedNodeId,
        stepLabel: (body.stepLabel || nodeId).slice(0, 200),
        conversationId: body.conversationId,
        messageId: body.messageId,
        tables: body.tables,
        document: body.document,
        preserveExistingDocument: body.document === undefined,
        sourceFile: body.sourceFile,
        parserEngine: body.parserEngine,
        updatedBy: scopedUserId,
        action: body.action || 'update_mission_step_tables',
      });
      res.json({ record });
    } catch (err) {
      console.error('[sqlite] Failed to save mission step:', err);
      res.status(500).json({ error: 'Erreur sauvegarde base SQLite aionui.db' });
    }
  });

  app.post('/api/mission-steps/import-doc', authenticateMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      fileName?: string;
      fileBase64?: string;
      nodeId?: string;
      stepLabel?: string;
      conversationId?: string;
      messageId?: string;
      designMode?: 'auto' | 'with-design' | 'without-design';
      designPreset?: DesignModelingPresetId;
    };

    if (!body?.fileName || !body?.fileBase64 || !body?.nodeId) {
      res.status(400).json({
        error: 'Fichier .doc, nom du fichier et identifiant étape requis.',
      });
      return;
    }

    try {
      const buffer = decodeBase64Upload(body.fileBase64);
      if (buffer.length === 0) {
        res.status(400).json({ error: 'Le fichier importé est vide.' });
        return;
      }

      const parsed = await parseDocFileToMissionTables(buffer, body.fileName.slice(0, 260), {
        designMode: body.designMode,
        designPreset: body.designPreset,
      });

      const scopedUserId = req.user?.id || 'user_admin_oha';
      const scopedNodeId = req.user?.role === 'admin' || body.nodeId.startsWith(`${scopedUserId}:`) ? body.nodeId : `${scopedUserId}:${body.nodeId}`;

      const record = saveStepTablesToServerSqlite({
        nodeId: scopedNodeId,
        stepLabel: (body.stepLabel || body.nodeId).slice(0, 200),
        conversationId: body.conversationId,
        messageId: body.messageId,
        tables: parsed.tables,
        sourceFile: body.fileName.slice(0, 260),
        parserEngine: parsed.parserEngine,
        updatedBy: scopedUserId,
        action: body.designMode === 'with-design' ? 'import_mission_step_doc_with_design' : body.designMode === 'without-design' ? 'import_mission_step_doc_without_design' : 'import_mission_step_doc',
      });

      res.json({
        tables: parsed.tables,
        parserEngine: parsed.parserEngine,
        detectedFormat: parsed.detectedFormat,
        warnings: parsed.warnings,
        record,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de lire les tables du fichier .doc.';
      res.status(422).json({ error: msg });
    }
  });

  app.post('/api/mission-steps/import-excel', authenticateMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      fileName?: string;
      fileBase64?: string;
      nodeId?: string;
      stepLabel?: string;
      conversationId?: string;
      messageId?: string;
      designMode?: 'auto' | 'with-design' | 'without-design';
      designPreset?: DesignModelingPresetId;
    };

    if (!body?.fileName || !body?.fileBase64 || !body?.nodeId) {
      res.status(400).json({
        error: 'Fichier Excel (.xlsx/.xls), nom du fichier et identifiant étape requis.',
      });
      return;
    }

    try {
      const buffer = decodeBase64Upload(body.fileBase64);
      if (buffer.length === 0) {
        res.status(400).json({ error: 'Le fichier Excel importé est vide.' });
        return;
      }

      const parsed = await parseExcelFileToMissionTables(buffer, body.fileName.slice(0, 260), {
        designMode: body.designMode,
        designPreset: body.designPreset,
      });

      const scopedUserId = req.user?.id || 'user_admin_oha';
      const scopedNodeId = req.user?.role === 'admin' || body.nodeId.startsWith(`${scopedUserId}:`) ? body.nodeId : `${scopedUserId}:${body.nodeId}`;

      const record = saveStepTablesToServerSqlite({
        nodeId: scopedNodeId,
        stepLabel: (body.stepLabel || body.nodeId).slice(0, 200),
        conversationId: body.conversationId,
        messageId: body.messageId,
        tables: parsed.tables,
        sourceFile: body.fileName.slice(0, 260),
        parserEngine: parsed.parserEngine,
        updatedBy: scopedUserId,
        action: body.designMode === 'with-design' ? 'import_mission_step_excel_with_design' : body.designMode === 'without-design' ? 'import_mission_step_excel_without_design' : 'import_mission_step_excel',
      });

      res.json({
        tables: parsed.tables,
        parserEngine: parsed.parserEngine,
        detectedFormat: parsed.detectedFormat,
        warnings: parsed.warnings,
        record,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de lire les tables du fichier Excel.';
      res.status(422).json({ error: msg });
    }
  });

  app.post('/api/mission-steps/import-doc-report', authenticateMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    const body = req.body as {
      fileName?: string;
      fileBase64?: string;
      nodeId?: string;
      stepLabel?: string;
      conversationId?: string;
      messageId?: string;
      designMode?: 'auto' | 'with-design' | 'without-design';
      designPreset?: DesignModelingPresetId;
    };

    if (!body?.fileName || !body?.fileBase64 || !body?.nodeId) {
      res.status(400).json({
        error: 'Fichier Word (.doc/.docx), nom du fichier et identifiant étape requis.',
      });
      return;
    }

    try {
      const buffer = decodeBase64Upload(body.fileBase64);
      if (buffer.length === 0) {
        res.status(400).json({ error: 'Le fichier Word importé est vide.' });
        return;
      }

      const parsed = await parseDocReportFileToMissionStep(buffer, body.fileName.slice(0, 260), (body.stepLabel || body.nodeId).slice(0, 200), {
        designMode: body.designMode,
        designPreset: body.designPreset,
      });

      const scopedUserId = req.user?.id || 'user_admin_oha';
      const scopedNodeId = req.user?.role === 'admin' || body.nodeId.startsWith(`${scopedUserId}:`) ? body.nodeId : `${scopedUserId}:${body.nodeId}`;

      const record = saveStepTablesToServerSqlite({
        nodeId: scopedNodeId,
        stepLabel: (body.stepLabel || body.nodeId).slice(0, 200),
        conversationId: body.conversationId,
        messageId: body.messageId,
        tables: parsed.tables,
        document: parsed.document,
        preserveExistingDocument: false,
        sourceFile: body.fileName.slice(0, 260),
        parserEngine: parsed.parserEngine,
        updatedBy: scopedUserId,
        action: body.designMode === 'with-design' ? 'import_mission_step_doc_report_with_design' : body.designMode === 'without-design' ? 'import_mission_step_doc_report_without_design' : 'import_mission_step_doc_report',
      });

      res.json({
        document: parsed.document,
        tables: parsed.tables,
        parserEngine: parsed.parserEngine,
        detectedFormat: parsed.detectedFormat,
        warnings: parsed.warnings,
        record,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de lire le document rapport Word (.doc/.docx).';
      res.status(422).json({ error: msg });
    }
  });
}
