import React, { useState, useRef, useCallback, useEffect } from 'react';
import ReactDOM from 'react-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import rehypeRaw from 'rehype-raw';
import * as XLSX from 'xlsx-republish';
import { Pencil, Check, Copy, Download, FileSpreadsheet, Plus, Trash2, Table2 } from 'lucide-react';
import CiaAccordionRenderer, { type CiaSection } from './CiaAccordionRenderer';
import CiaMethodoAccordionRenderer from './CiaMethodoAccordionRenderer';
import CiaQcmAccordionRenderer from './CiaQcmAccordionRenderer';
import HeatmapRisqueRenderer from './HeatmapRisqueRenderer';

interface MarkdownMessageProps {
  messageId: string;
  content: string;
  isDark: boolean;
  onUpdateMessageContent?: (messageId: string, newContent: string) => Promise<void>;
}

interface ContextMenuState {
  x: number;
  y: number;
  rowIndex: number;
  colIndex: number;
  isHeader: boolean;
}

function extractTableMatrix(tableEl: HTMLTableElement): { headers: string[]; rows: string[][] } {
  const headers: string[] = [];
  const headerCells = tableEl.querySelectorAll('thead tr:first-child th');
  headerCells.forEach((th) => {
    headers.push((th.textContent || '').trim());
  });

  const rows: string[][] = [];
  const bodyRows = tableEl.querySelectorAll('tbody tr');
  bodyRows.forEach((tr) => {
    const cells: string[] = [];
    tr.querySelectorAll('td').forEach((td) => {
      cells.push((td.textContent || '').trim());
    });
    if (cells.length > 0) {
      rows.push(cells);
    }
  });

  return { headers, rows };
}

function matrixToMarkdown(headers: string[], rows: string[][]): string {
  const cleanCell = (val: string) => val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
  const headerLine = `| ${headers.map((h) => cleanCell(h)).join(' | ')} |`;
  const sepLine = `| ${headers.map(() => '---').join(' | ')} |`;
  const rowLines = rows.map((row) => `| ${headers.map((_, i) => cleanCell(row[i] ?? '')).join(' | ')} |`);
  return [headerLine, sepLine, ...rowLines].join('\n');
}

function replaceNthMarkdownTable(markdown: string, tableIndex: number, newTableMd: string): string {
  const lines = markdown.split('\n');
  const tableRanges: Array<{ start: number; end: number }> = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const isTableHeader = line.startsWith('|') && line.endsWith('|');
    const isSeparator = /^\|[\s:|-]+\|$/.test(nextLine);

    if (isTableHeader && isSeparator) {
      const start = i;
      let end = i + 1;
      while (end + 1 < lines.length && lines[end + 1].trim().startsWith('|')) {
        end++;
      }
      tableRanges.push({ start, end });
      i = end + 1;
    } else {
      i++;
    }
  }

  const target = tableRanges[tableIndex];
  if (!target) return markdown;

  const updatedLines = [...lines.slice(0, target.start), ...newTableMd.split('\n'), ...lines.slice(target.end + 1)];
  return updatedLines.join('\n');
}

const InteractiveTableWrapper: React.FC<{
  children: React.ReactNode;
  messageId: string;
  tableIndex: number;
  fullMarkdown: string;
  onUpdateMessageContent?: (messageId: string, newContent: string) => Promise<void>;
}> = ({ children, messageId, tableIndex, fullMarkdown, onUpdateMessageContent }) => {
  const tableRef = useRef<HTMLTableElement | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    const closeMenu = () => setContextMenu(null);
    if (contextMenu) {
      document.addEventListener('click', closeMenu);
      return () => document.removeEventListener('click', closeMenu);
    }
    return undefined;
  }, [contextMenu]);

  const persistCurrentTable = useCallback(async () => {
    if (!tableRef.current || !onUpdateMessageContent) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    if (headers.length === 0) return;
    const newTableMd = matrixToMarkdown(headers, rows);
    const nextMarkdown = replaceNthMarkdownTable(fullMarkdown, tableIndex, newTableMd);
    if (nextMarkdown !== fullMarkdown) {
      setSaving(true);
      try {
        await onUpdateMessageContent(messageId, nextMarkdown);
      } finally {
        setSaving(false);
      }
    }
  }, [fullMarkdown, messageId, onUpdateMessageContent, tableIndex]);

  const toggleEditMode = async () => {
    if (isEditing) {
      await persistCurrentTable();
      setIsEditing(false);
    } else {
      setIsEditing(true);
    }
  };

  const handleAddRow = async (insertAt?: number) => {
    if (!tableRef.current) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    if (headers.length === 0) return;
    const emptyRow = headers.map(() => '');
    const nextRows = [...rows];
    if (typeof insertAt === 'number' && insertAt >= 0 && insertAt <= nextRows.length) {
      nextRows.splice(insertAt, 0, emptyRow);
    } else {
      nextRows.push(emptyRow);
    }
    if (onUpdateMessageContent) {
      const newTableMd = matrixToMarkdown(headers, nextRows);
      const nextMarkdown = replaceNthMarkdownTable(fullMarkdown, tableIndex, newTableMd);
      await onUpdateMessageContent(messageId, nextMarkdown);
    }
  };

  const handleDeleteRow = async (rowIndex: number) => {
    if (!tableRef.current || !onUpdateMessageContent) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    if (rows.length <= 1 || rowIndex < 0 || rowIndex >= rows.length) return;
    const nextRows = rows.filter((_, idx) => idx !== rowIndex);
    const newTableMd = matrixToMarkdown(headers, nextRows);
    const nextMarkdown = replaceNthMarkdownTable(fullMarkdown, tableIndex, newTableMd);
    await onUpdateMessageContent(messageId, nextMarkdown);
  };

  const handleAddColumn = async (insertAt?: number) => {
    if (!tableRef.current || !onUpdateMessageContent) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    if (headers.length === 0) return;
    const pos = typeof insertAt === 'number' && insertAt >= 0 && insertAt <= headers.length ? insertAt : headers.length;
    const nextHeaders = [...headers];
    nextHeaders.splice(pos, 0, `Col ${headers.length + 1}`);
    const nextRows = rows.map((r) => {
      const copy = [...r];
      copy.splice(pos, 0, '');
      return copy;
    });
    const newTableMd = matrixToMarkdown(nextHeaders, nextRows);
    const nextMarkdown = replaceNthMarkdownTable(fullMarkdown, tableIndex, newTableMd);
    await onUpdateMessageContent(messageId, nextMarkdown);
  };

  const handleDeleteColumn = async (colIndex: number) => {
    if (!tableRef.current || !onUpdateMessageContent) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    if (headers.length <= 1 || colIndex < 0 || colIndex >= headers.length) return;
    const nextHeaders = headers.filter((_, idx) => idx !== colIndex);
    const nextRows = rows.map((r) => r.filter((_, idx) => idx !== colIndex));
    const newTableMd = matrixToMarkdown(nextHeaders, nextRows);
    const nextMarkdown = replaceNthMarkdownTable(fullMarkdown, tableIndex, newTableMd);
    await onUpdateMessageContent(messageId, nextMarkdown);
  };

  const handleCopyTable = async () => {
    if (!tableRef.current) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    const tsv = [headers.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleExportCsv = () => {
    if (!tableRef.current) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    const escapeCsv = (cell: string) => `"${cell.replace(/"/g, '""')}"`;
    const csvContent = [headers.map(escapeCsv).join(';'), ...rows.map((r) => r.map(escapeCsv).join(';'))].join('\n');
    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `e-audit-tableau-${tableIndex + 1}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    if (!tableRef.current) return;
    const { headers, rows } = extractTableMatrix(tableRef.current);
    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'E-audit');
    XLSX.writeFile(workbook, `e-audit-tableau-${tableIndex + 1}.xlsx`);
  };

  const handleTableContextMenu = (e: React.MouseEvent<HTMLTableElement>) => {
    const target = e.target as HTMLElement;
    const cell = target.closest('td, th') as HTMLTableCellElement | null;
    if (!cell) return;
    e.preventDefault();
    const tr = cell.parentElement as HTMLTableRowElement | null;
    const isHeader = cell.tagName.toLowerCase() === 'th';
    const colIndex = cell.cellIndex;
    let rowIndex = 0;
    if (!isHeader && tr && tr.parentElement) {
      rowIndex = Array.from(tr.parentElement.children).indexOf(tr);
    }
    setContextMenu({
      x: Math.min(e.clientX, window.innerWidth - 230),
      y: Math.min(e.clientY, window.innerHeight - 280),
      rowIndex,
      colIndex,
      isHeader,
    });
  };

  return (
    <div className='my-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-sm overflow-hidden' data-eaudit-table-card='true'>
      <div className='flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-700 text-xs'>
        <div className='flex items-center gap-1.5 text-gray-600 dark:text-gray-300'>
          <Table2 className='w-3.5 h-3.5 text-[#6b1102] dark:text-[#ff6b5b]' />
          <span className='font-medium'>Tableau E-audit</span>
          <span className='hidden sm:inline text-gray-400 dark:text-gray-500'>· Clic droit pour le Menu Table</span>
        </div>

        <div className='flex flex-wrap items-center gap-1'>
          <button type='button' onClick={() => void toggleEditMode()} disabled={saving} className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-medium transition-colors cursor-pointer ${isEditing ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700'}`}>
            {isEditing ? <Check className='w-3 h-3' /> : <Pencil className='w-3 h-3' />}
            <span>{saving ? 'Enregistrement...' : isEditing ? 'Valider' : 'Éditer'}</span>
          </button>

          <button type='button' onClick={() => void handleAddRow()} title='Ajouter une ligne' className='inline-flex items-center gap-1 px-2 py-1 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 transition-colors cursor-pointer'>
            <Plus className='w-3 h-3' />
            <span>Ligne</span>
          </button>

          <button type='button' onClick={() => void handleAddColumn()} title='Ajouter une colonne' className='inline-flex items-center gap-1 px-2 py-1 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 transition-colors cursor-pointer'>
            <Plus className='w-3 h-3' />
            <span>Col</span>
          </button>

          <button type='button' onClick={() => void handleCopyTable()} className='inline-flex items-center gap-1 px-2 py-1 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 transition-colors cursor-pointer'>
            <Copy className='w-3 h-3' />
            <span>{copied ? 'Copié' : 'Copier'}</span>
          </button>

          <button type='button' onClick={handleExportCsv} className='inline-flex items-center gap-1 px-2 py-1 rounded-md text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 transition-colors cursor-pointer'>
            <Download className='w-3 h-3' />
            <span>CSV</span>
          </button>

          <button type='button' onClick={handleExportExcel} className='inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#6b1102]/10 text-[#6b1102] dark:bg-[#6b1102]/30 dark:text-[#ff8a7a] hover:bg-[#6b1102]/20 font-medium transition-colors cursor-pointer'>
            <FileSpreadsheet className='w-3 h-3' />
            <span>Excel</span>
          </button>
        </div>
      </div>

      <div className='w-full overflow-x-auto p-2 eaudit-scroll'>
        <table
          ref={tableRef}
          data-message-id={messageId}
          data-table-index={tableIndex}
          onContextMenu={handleTableContextMenu}
          onBlur={() => {
            if (isEditing) {
              void persistCurrentTable();
            }
          }}
          contentEditable={isEditing}
          suppressContentEditableWarning
          className={`min-w-full border border-gray-200 dark:border-gray-700 rounded-lg ${isEditing ? 'outline-2 outline-[#6b1102]/50' : ''}`}
        >
          {children}
        </table>
      </div>

      {contextMenu &&
        ReactDOM.createPortal(
          <div style={{ top: contextMenu.y, left: contextMenu.x }} onClick={(e) => e.stopPropagation()} className='fixed z-[9999] w-56 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-2xl py-1.5 text-xs text-gray-700 dark:text-gray-200'>
            <div className='px-3 py-1.5 font-semibold text-[#6b1102] dark:text-[#ff8a7a] border-b border-gray-100 dark:border-gray-700'>Menu Table E-audit</div>
            <button
              type='button'
              onClick={() => {
                setContextMenu(null);
                void toggleEditMode();
              }}
              className='w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2 cursor-pointer'
            >
              <Pencil className='w-3.5 h-3.5' />
              <span>{isEditing ? 'Terminer et sauvegarder' : 'Activer l’édition'}</span>
            </button>
            {!contextMenu.isHeader && (
              <>
                <button
                  type='button'
                  onClick={() => {
                    setContextMenu(null);
                    void handleAddRow(contextMenu.rowIndex);
                  }}
                  className='w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2 cursor-pointer'
                >
                  <Plus className='w-3.5 h-3.5' />
                  <span>Insérer une ligne au-dessus</span>
                </button>
                <button
                  type='button'
                  onClick={() => {
                    setContextMenu(null);
                    void handleAddRow(contextMenu.rowIndex + 1);
                  }}
                  className='w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2 cursor-pointer'
                >
                  <Plus className='w-3.5 h-3.5' />
                  <span>Insérer une ligne en dessous</span>
                </button>
                <button
                  type='button'
                  onClick={() => {
                    setContextMenu(null);
                    void handleDeleteRow(contextMenu.rowIndex);
                  }}
                  className='w-full text-left px-3 py-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center gap-2 cursor-pointer'
                >
                  <Trash2 className='w-3.5 h-3.5' />
                  <span>Supprimer cette ligne</span>
                </button>
              </>
            )}
            <div className='my-1 border-t border-gray-100 dark:border-gray-700' />
            <button
              type='button'
              onClick={() => {
                setContextMenu(null);
                void handleAddColumn(contextMenu.colIndex + 1);
              }}
              className='w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2 cursor-pointer'
            >
              <Plus className='w-3.5 h-3.5' />
              <span>Ajouter une colonne à droite</span>
            </button>
            <button
              type='button'
              onClick={() => {
                setContextMenu(null);
                void handleDeleteColumn(contextMenu.colIndex);
              }}
              className='w-full text-left px-3 py-2 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center gap-2 cursor-pointer'
            >
              <Trash2 className='w-3.5 h-3.5' />
              <span>Supprimer cette colonne</span>
            </button>
            <div className='my-1 border-t border-gray-100 dark:border-gray-700' />
            <button
              type='button'
              onClick={() => {
                setContextMenu(null);
                handleExportExcel();
              }}
              className='w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center gap-2 cursor-pointer'
            >
              <FileSpreadsheet className='w-3.5 h-3.5' />
              <span>Exporter en Excel (.xlsx)</span>
            </button>
          </div>,
          document.body
        )}
    </div>
  );
};

const MarkdownMessage: React.FC<MarkdownMessageProps> = ({ messageId, content, isDark, onUpdateMessageContent }) => {
  if (content.startsWith('__CIA_METHODO_ACCORDION__')) {
    try {
      const payload = JSON.parse(content.slice('__CIA_METHODO_ACCORDION__'.length)) as CiaSection[];
      return <CiaMethodoAccordionRenderer data={payload} isDark={isDark} />;
    } catch {
      // Fall through to markdown
    }
  }

  if (content.startsWith('__METHODO_REVISION_ACCORDION__')) {
    try {
      const payload = JSON.parse(content.slice('__METHODO_REVISION_ACCORDION__'.length)) as CiaSection[];
      return <CiaMethodoAccordionRenderer data={payload} isDark={isDark} />;
    } catch {
      // Fall through to markdown
    }
  }

  if (content.startsWith('__GUIDE_COMMANDES_ACCORDION__')) {
    try {
      const parsed = JSON.parse(content.slice('__GUIDE_COMMANDES_ACCORDION__'.length)) as Array<{ data?: CiaSection[] }>;
      const sections = Array.isArray(parsed) && Array.isArray(parsed[0]?.data) ? parsed[0].data : (parsed as unknown as CiaSection[]);
      return <CiaAccordionRenderer data={sections} isDark={isDark} />;
    } catch {
      // Fall through to markdown
    }
  }

  if (content.startsWith('__HEATMAP_RISQUE_ACCORDION__')) {
    try {
      const payload = JSON.parse(content.slice('__HEATMAP_RISQUE_ACCORDION__'.length)) as unknown[];
      return <HeatmapRisqueRenderer data={payload} isDark={isDark} />;
    } catch {
      // Fall through to markdown
    }
  }

  if (content.startsWith('__CIA_QCM_ACCORDION__')) {
    try {
      const payload = JSON.parse(content.slice('__CIA_QCM_ACCORDION__'.length)) as Array<Record<string, unknown>>;
      return <CiaQcmAccordionRenderer data={payload} isDark={isDark} />;
    } catch {
      // Fall through to markdown
    }
  }

  if (content.startsWith('__CIA_ACCORDION__')) {
    try {
      const payload = JSON.parse(content.slice('__CIA_ACCORDION__'.length)) as CiaSection[];
      return <CiaAccordionRenderer data={payload} isDark={isDark} />;
    } catch {
      // Fall through to markdown
    }
  }

  let tableCounter = 0;

  return (
    <div className='prose prose-base dark:prose-invert max-w-none text-sm leading-relaxed text-gray-800 dark:text-gray-200 break-words'>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw]}
        components={{
          table: ({ children }) => {
            const currentIdx = tableCounter++;
            return (
              <InteractiveTableWrapper messageId={messageId} tableIndex={currentIdx} fullMarkdown={content} onUpdateMessageContent={onUpdateMessageContent}>
                {children}
              </InteractiveTableWrapper>
            );
          },
          a: ({ href, children }) => (
            <a href={href} target='_blank' rel='noopener noreferrer' className='text-[#6b1102] dark:text-[#ff8a7a] underline hover:opacity-80'>
              {children}
            </a>
          ),
          p: ({ children }) => <p className='my-2 leading-relaxed'>{children}</p>,
          ul: ({ children }) => <ul className='list-disc pl-5 my-2 space-y-1'>{children}</ul>,
          ol: ({ children }) => <ol className='list-decimal pl-5 my-2 space-y-1'>{children}</ol>,
          code: ({ children, className }) => {
            const isBlock = Boolean(className);
            if (isBlock) {
              return <code className='block p-3 rounded-lg bg-gray-100 dark:bg-gray-800 text-xs font-mono overflow-x-auto my-2'>{children}</code>;
            }
            return <code className='px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-xs font-mono text-[#6b1102] dark:text-[#ff8a7a]'>{children}</code>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export default MarkdownMessage;
