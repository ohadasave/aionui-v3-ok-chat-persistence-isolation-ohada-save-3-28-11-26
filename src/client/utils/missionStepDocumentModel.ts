import type { MissionStepDocBlock, MissionStepDocumentData } from '../types/missionStepDocument';
import type { WorkflowTreeNode } from '../types/workflow';
import { buildFormatageDataForNode, type ParsedBaseTable } from './missionStepsFormatData';

export interface RenderedDocumentPageItem {
  block: MissionStepDocBlock;
  resolvedTable?: ParsedBaseTable;
  resolvedTableIndex?: number;
}

export interface PaginatedDocumentPage {
  pageNumber: number;
  totalPages: number;
  items: RenderedDocumentPageItem[];
}

function makeBlockId(prefix: string, index: number): string {
  return `${prefix}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

export function buildDefaultMissionStepReportDocument(node: WorkflowTreeNode, tables: ParsedBaseTable[], clientName = 'E-audit Client'): MissionStepDocumentData {
  const formatPayload = buildFormatageDataForNode(node, clientName, '2026');
  const blocks: MissionStepDocBlock[] = [];

  const firstTable = tables[0];
  if (firstTable) {
    blocks.push({
      id: makeBlockId('tbl', 0),
      type: 'table',
      tableId: firstTable.id,
      tableIndex: 0,
    });
  }

  blocks.push(
    {
      id: makeBlockId('h1', 1),
      type: 'heading',
      level: 1,
      text: `1. Procédure : ${node.label}`,
    },
    {
      id: makeBlockId('h2', 2),
      type: 'heading',
      level: 2,
      text: "1.1 Objet et champ d'application",
    },
    {
      id: makeBlockId('h3', 3),
      type: 'heading',
      level: 3,
      text: '1.1.1 Objet de la phase de contrôle',
    },
    {
      id: makeBlockId('p', 4),
      type: 'paragraph',
      text: `Cette section formalise la démarche d'audit applicable à l'étape « ${node.label} » (${formatPayload.phase} · Réf. ${formatPayload.reference}) pour l'entité ${clientName}. Elle précise le référentiel méthodologique, le périmètre des vérifications et les éléments probants attendus pour sécuriser le dossier de mission.`,
    },
    {
      id: makeBlockId('p', 5),
      type: 'paragraph',
      text: `Les travaux sont conduits en conformité avec les normes CRIPP applicables (${formatPayload.norme || 'Normes professionnelles d’audit interne'}). Chaque contrôle fait l'objet d'une documentation traçable et d'une revue de supervision avant validation finale.`,
    }
  );

  if (tables.length > 1) {
    blocks.push({
      id: makeBlockId('pb', 6),
      type: 'page-break',
    });

    blocks.push(
      {
        id: makeBlockId('h1', 7),
        type: 'heading',
        level: 1,
        text: "2. Programme de vérifications et matrices d'audit",
      },
      {
        id: makeBlockId('h2', 8),
        type: 'heading',
        level: 2,
        text: '2.1 Tableaux de travail et tests détaillés',
      }
    );

    tables.slice(1).forEach((tbl, relIdx) => {
      const tIndex = relIdx + 1;
      blocks.push({
        id: makeBlockId('h3', 20 + tIndex),
        type: 'heading',
        level: 3,
        text: `2.1.${tIndex} ${tbl.title || `Tableau ${tIndex + 1}`}`,
      });
      blocks.push({
        id: makeBlockId('tbl', 40 + tIndex),
        type: 'table',
        tableId: tbl.id,
        tableIndex: tIndex,
      });
      blocks.push({
        id: makeBlockId('p', 60 + tIndex),
        type: 'paragraph',
        text: `Synthèse intermédiaire : les éléments consignés ci-dessus servent de base à l'évaluation de la maîtrise des risques et à la formulation des constats de l'étape « ${node.label} ».`,
      });
    });
  }

  return {
    headerText: `Logiciel E-audit Pro – ${node.label}`,
    footerText: `Automatisez vos activités d'audit, risques et contrôles · ${clientName}`,
    blocks,
    updatedAt: Date.now(),
  };
}

export function syncDocumentWithTables(doc: MissionStepDocumentData, tables: ParsedBaseTable[]): MissionStepDocumentData {
  const byId = new Map<string, number>();
  tables.forEach((t, idx) => {
    if (t.id) byId.set(t.id, idx);
  });

  const seenIndices = new Set<number>();
  const nextBlocks: MissionStepDocBlock[] = [];

  for (const block of doc.blocks) {
    if (block.type !== 'table') {
      nextBlocks.push(block);
      continue;
    }
    let resolvedIdx = block.tableId ? byId.get(block.tableId) : undefined;
    if (resolvedIdx === undefined && typeof block.tableIndex === 'number' && tables[block.tableIndex]) {
      resolvedIdx = block.tableIndex;
    }
    if (resolvedIdx !== undefined && tables[resolvedIdx]) {
      seenIndices.add(resolvedIdx);
      nextBlocks.push({
        ...block,
        tableId: tables[resolvedIdx].id,
        tableIndex: resolvedIdx,
      });
    }
  }

  tables.forEach((t, idx) => {
    if (!seenIndices.has(idx)) {
      nextBlocks.push({
        id: makeBlockId('tbl-sync', idx),
        type: 'table',
        tableId: t.id,
        tableIndex: idx,
      });
    }
  });

  return {
    ...doc,
    blocks: nextBlocks,
  };
}

export function countWordsInDocument(doc: MissionStepDocumentData, tables: ParsedBaseTable[]): number {
  let text = '';
  for (const b of doc.blocks) {
    if (b.type === 'heading' || b.type === 'paragraph') {
      text += ' ' + b.text;
    } else if (b.type === 'table') {
      const tbl = tables.find((t) => t.id === b.tableId) ?? (typeof b.tableIndex === 'number' ? tables[b.tableIndex] : undefined);
      if (tbl) {
        text += ' ' + tbl.headers.join(' ');
        for (const r of tbl.rows) {
          text += ' ' + r.join(' ');
        }
      }
    }
  }
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}
