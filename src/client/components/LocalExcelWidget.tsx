import React, { useState } from 'react';
import * as XLSX from 'xlsx-republish';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';

interface LocalExcelWidgetProps {
  format: string;
  method?: string;
  sampleSize?: number | null;
  interval?: number | null;
  fixedRecords?: number[] | null;
  monetaryColumn?: string | null;
}

const LocalExcelWidget: React.FC<LocalExcelWidgetProps> = ({ format, method = 'random', sampleSize, interval, fixedRecords, monetaryColumn }) => {
  const [fileName, setFileName] = useState<string>('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [sampledRows, setSampledRows] = useState<Record<string, unknown>[]>([]);
  const [error, setError] = useState<string>('');
  const [sizeInput, setSizeInput] = useState<number>(sampleSize || 10);

  const runSampling = (allRows: Record<string, unknown>[], cols: string[], targetCount: number) => {
    if (allRows.length === 0) return [];
    const n = Math.min(Math.max(1, targetCount), allRows.length);

    if (method === 'fixed' && fixedRecords && fixedRecords.length > 0) {
      return fixedRecords.map((idx) => allRows[idx - 1]).filter((r): r is Record<string, unknown> => Boolean(r));
    }

    if (method === 'systematic') {
      const step = interval && interval > 0 ? interval : Math.max(1, Math.floor(allRows.length / n));
      const res: Record<string, unknown>[] = [];
      for (let i = 0; i < allRows.length && res.length < n; i += step) {
        res.push(allRows[i]);
      }
      return res;
    }

    if (method === 'monetary') {
      const col = monetaryColumn && cols.includes(monetaryColumn) ? monetaryColumn : cols.find((c) => allRows.some((r) => typeof r[c] === 'number' || !Number.isNaN(Number(r[c]))));
      if (col) {
        const sorted = [...allRows].sort((a, b) => Math.abs(Number(b[col]) || 0) - Math.abs(Number(a[col]) || 0));
        return sorted.slice(0, n);
      }
    }

    if (method === 'with_replacement') {
      const res: Record<string, unknown>[] = [];
      for (let i = 0; i < n; i++) {
        res.push(allRows[Math.floor(Math.random() * allRows.length)]);
      }
      return res;
    }

    // Random or stratified fallback
    const shuffled = [...allRows].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, n);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) throw new Error('Aucune feuille trouvée dans le classeur.');
      const ws = wb.Sheets[firstSheet];
      const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
      if (jsonRows.length === 0) throw new Error('La feuille Excel est vide.');
      const cols = Object.keys(jsonRows[0]);
      setFileName(file.name);
      setHeaders(cols);
      setRows(jsonRows);

      if (format === 'local_data_analyst') {
        setSampledRows(runSampling(jsonRows, cols, sizeInput));
      } else {
        setSampledRows(jsonRows.slice(0, 50));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de lire le fichier Excel.');
    }
  };

  const handleExportSample = () => {
    if (sampledRows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(sampledRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Résultat');
    XLSX.writeFile(wb, `eaudit-resultat-${Date.now()}.xlsx`);
  };

  return (
    <div className='mt-3 p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 space-y-3'>
      <div className='flex items-center justify-between flex-wrap gap-2'>
        <div className='flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-gray-100'>
          <FileSpreadsheet className='w-4 h-4 text-[#6b1102] dark:text-[#ff6b5b]' />
          <span>{format === 'local_data_analyst' ? 'Module Échantillonnage Excel' : 'Import Balance / Données Excel'}</span>
        </div>

        <div className='flex items-center gap-2'>
          {format === 'local_data_analyst' && (
            <label className='flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300'>
              <span>Taille :</span>
              <input
                type='number'
                min={1}
                value={sizeInput}
                onChange={(e) => {
                  const val = Math.max(1, Number(e.target.value) || 1);
                  setSizeInput(val);
                  if (rows.length > 0) setSampledRows(runSampling(rows, headers, val));
                }}
                className='w-16 px-2 py-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-xs'
              />
            </label>
          )}
          <label className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#6b1102] hover:bg-[#8b2112] text-white text-xs font-medium cursor-pointer transition-colors'>
            <Upload className='w-3.5 h-3.5' />
            <span>{fileName ? 'Changer le fichier' : 'Sélectionner Excel (.xlsx/.csv)'}</span>
            <input type='file' accept='.xlsx,.xls,.csv' className='hidden' onChange={handleFileChange} />
          </label>
          {sampledRows.length > 0 && (
            <button type='button' onClick={handleExportSample} className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium cursor-pointer'>
              <Download className='w-3.5 h-3.5' />
              <span>Exporter ({sampledRows.length})</span>
            </button>
          )}
        </div>
      </div>

      {error && <div className='text-xs text-red-600 dark:text-red-400'>{error}</div>}

      {fileName && sampledRows.length > 0 && (
        <div className='space-y-2'>
          <div className='text-xs text-gray-600 dark:text-gray-400'>
            Fichier : <strong>{fileName}</strong> · {rows.length} ligne(s) totales · {sampledRows.length} ligne(s) affichée(s)
          </div>
          <div className='overflow-x-auto max-h-80 rounded-lg border border-gray-200 dark:border-gray-700'>
            <table className='min-w-full'>
              <thead>
                <tr>
                  {headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sampledRows.map((row, idx) => (
                  <tr key={idx}>
                    {headers.map((h) => (
                      <td key={h}>{String(row[h] ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default LocalExcelWidget;
