import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx-republish';
import { Check, Copy, Download, FileSpreadsheet, Pencil, Plus, Table as TableIcon } from 'lucide-react';

interface TableToolbarWrapperProps {
  children: React.ReactNode;
  onTableModified?: () => void;
}

const TableToolbarWrapper: React.FC<TableToolbarWrapperProps> = ({ children, onTableModified }) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  const getTableElement = (): HTMLTableElement | null => {
    return wrapperRef.current?.querySelector('table') || null;
  };

  const toggleEditMode = () => {
    const table = getTableElement();
    if (!table) return;
    const nextState = !isEditing;
    const cells = table.querySelectorAll('tbody td');
    cells.forEach((cell) => {
      if (nextState) {
        cell.setAttribute('contenteditable', 'true');
      } else {
        cell.removeAttribute('contenteditable');
      }
    });
    setIsEditing(nextState);
    if (!nextState && onTableModified) {
      onTableModified();
    }
  };

  const handleAddRow = () => {
    const table = getTableElement();
    if (!table) return;
    const tbody = table.querySelector('tbody') || table;
    const headerCells = table.querySelectorAll('thead tr:last-child th');
    const firstBodyRow = tbody.querySelector('tr');
    const colCount = firstBodyRow ? firstBodyRow.children.length : headerCells.length || 1;

    const newRow = document.createElement('tr');
    for (let i = 0; i < colCount; i++) {
      const td = document.createElement('td');
      td.textContent = i === 0 ? String(tbody.querySelectorAll('tr').length + 1) : '';
      if (isEditing) td.setAttribute('contenteditable', 'true');
      newRow.appendChild(td);
    }
    tbody.appendChild(newRow);
    onTableModified?.();
  };

  const handleAddCol = () => {
    const table = getTableElement();
    if (!table) return;
    const theadRows = table.querySelectorAll('thead tr');
    if (theadRows.length > 0) {
      const lastHeaderRow = theadRows[theadRows.length - 1];
      const th = document.createElement('th');
      th.textContent = `Colonne ${lastHeaderRow.children.length + 1}`;
      lastHeaderRow.appendChild(th);
    }
    const bodyRows = table.querySelectorAll('tbody tr');
    bodyRows.forEach((row) => {
      const td = document.createElement('td');
      td.textContent = '-';
      if (isEditing) td.setAttribute('contenteditable', 'true');
      row.appendChild(td);
    });
    onTableModified?.();
  };

  const extractMatrix = (table: HTMLTableElement): string[][] => {
    const rows = Array.from(table.querySelectorAll('tr'));
    return rows.map((tr) => Array.from(tr.querySelectorAll('th, td')).map((cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim()));
  };

  const handleCopy = async () => {
    const table = getTableElement();
    if (!table) return;
    const matrix = extractMatrix(table);
    const tsv = matrix.map((r) => r.join('\t')).join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleExportCsv = () => {
    const table = getTableElement();
    if (!table) return;
    const matrix = extractMatrix(table);
    const csv = matrix.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tableau-eaudit-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportExcel = () => {
    const table = getTableElement();
    if (!table) return;
    const wb = XLSX.utils.table_to_book(table, { sheet: 'E-audit' });
    XLSX.writeFile(wb, `tableau-eaudit-${Date.now()}.xlsx`);
  };

  return (
    <div ref={wrapperRef} data-eaudit-table='true' className='my-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-sm overflow-hidden'>
      <div className='flex items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800/80 border-b border-gray-200 dark:border-gray-700 flex-wrap'>
        <div className='flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400'>
          <TableIcon className='w-3.5 h-3.5 text-[#6b1102] dark:text-[#ff6b5b]' />
          <span className='font-medium text-gray-700 dark:text-gray-200'>Tableau E-audit</span>
          <span className='hidden sm:inline'>· Clic droit pour le Menu Table</span>
        </div>

        <div className='flex items-center gap-1.5 flex-wrap'>
          <button type='button' onClick={toggleEditMode} className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${isEditing ? 'bg-[#6b1102] text-white' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700'}`}>
            <Pencil className='w-3 h-3' />
            <span>{isEditing ? 'Terminer' : 'Éditer'}</span>
          </button>
          <button type='button' onClick={handleAddRow} className='inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 cursor-pointer'>
            <Plus className='w-3 h-3' />
            <span>Ligne</span>
          </button>
          <button type='button' onClick={handleAddCol} className='inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 cursor-pointer'>
            <Plus className='w-3 h-3' />
            <span>Col</span>
          </button>
          <button type='button' onClick={handleCopy} className='inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 cursor-pointer'>
            {copied ? <Check className='w-3 h-3 text-green-600' /> : <Copy className='w-3 h-3' />}
            <span>{copied ? 'Copié' : 'Copier'}</span>
          </button>
          <button type='button' onClick={handleExportCsv} className='inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-gray-700 cursor-pointer'>
            <Download className='w-3 h-3' />
            <span>CSV</span>
          </button>
          <button type='button' onClick={handleExportExcel} className='inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium bg-[#6b1102]/10 text-[#6b1102] dark:bg-[#6b1102]/30 dark:text-[#ffb4a9] hover:bg-[#6b1102]/20 cursor-pointer'>
            <FileSpreadsheet className='w-3 h-3' />
            <span>Excel</span>
          </button>
        </div>
      </div>
      <div className='overflow-x-auto p-2'>{children}</div>
    </div>
  );
};

export default TableToolbarWrapper;
