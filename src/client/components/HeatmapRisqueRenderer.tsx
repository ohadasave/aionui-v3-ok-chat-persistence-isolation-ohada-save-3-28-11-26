import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface HeatmapRisqueRendererProps {
  data: unknown[];
  isDark?: boolean;
}

function getRiskBadgeClass(value: string): string {
  const lower = value.toLowerCase();
  if (lower.includes('critique') || lower.includes('élevé') || lower.includes('eleve') || lower.includes('fort') || lower.includes('rouge') || lower.includes('high')) {
    return 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800';
  }
  if (lower.includes('moyen') || lower.includes('modéré') || lower.includes('modere') || lower.includes('orange') || lower.includes('jaune') || lower.includes('medium')) {
    return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
  }
  if (lower.includes('faible') || lower.includes('bas') || lower.includes('vert') || lower.includes('low')) {
    return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  }
  return 'bg-gray-100 text-gray-700 border-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700';
}

const HeatmapRisqueRenderer: React.FC<HeatmapRisqueRendererProps> = ({ data }) => {
  const firstItem = Array.isArray(data) && data.length > 0 && data[0] && typeof data[0] === 'object' ? (data[0] as Record<string, unknown>) : null;
  const dataObj = firstItem?.data && typeof firstItem.data === 'object' && !Array.isArray(firstItem.data) ? (firstItem.data as Record<string, unknown>) : null;

  const cartographieKey = dataObj ? Object.keys(dataObj).find((k) => k.toLowerCase().includes('etape') && k.toLowerCase().includes('cartographie')) : undefined;
  const tables = cartographieKey && dataObj && Array.isArray(dataObj[cartographieKey]) ? (dataObj[cartographieKey] as unknown[]) : [];

  const table1Wrapper = tables[0] && typeof tables[0] === 'object' ? (tables[0] as Record<string, unknown>) : null;
  const table1Key = table1Wrapper ? Object.keys(table1Wrapper)[0] : undefined;
  const headerInfo = table1Key && table1Wrapper?.[table1Key] && typeof table1Wrapper[table1Key] === 'object' && !Array.isArray(table1Wrapper[table1Key]) ? (table1Wrapper[table1Key] as Record<string, unknown>) : null;

  const table2Wrapper = tables[1] && typeof tables[1] === 'object' ? (tables[1] as Record<string, unknown>) : null;
  const table2Key = table2Wrapper ? Object.keys(table2Wrapper)[0] : undefined;
  const riskRows = table2Key && Array.isArray(table2Wrapper?.[table2Key]) ? (table2Wrapper[table2Key] as Array<Record<string, unknown>>) : [];

  const columns = riskRows.length > 0 ? Object.keys(riskRows[0]) : [];

  return (
    <div className='my-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-sm overflow-hidden'>
      <div className='flex items-center justify-between gap-2 px-4 py-3 bg-gradient-to-r from-[#6b1102] to-[#9b1b06] text-white'>
        <div className='flex items-center gap-2'>
          <AlertTriangle className='w-4 h-4' />
          <span className='font-semibold text-sm'>{cartographieKey || 'Cartographie & Heatmap des Risques'}</span>
        </div>
        <span className='text-xs px-2 py-0.5 rounded bg-white/15 font-medium'>{riskRows.length} risques</span>
      </div>

      {headerInfo && (
        <div className='grid grid-cols-1 sm:grid-cols-2 gap-2 px-4 py-3 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-200 dark:border-gray-700 text-xs'>
          {Object.entries(headerInfo).map(([k, v]) => (
            <div key={k} className='flex flex-col'>
              <span className='text-gray-500 dark:text-gray-400 font-medium uppercase tracking-wider text-[10px]'>{k}</span>
              <span className='text-gray-900 dark:text-gray-100 font-medium'>{String(v ?? '-')}</span>
            </div>
          ))}
        </div>
      )}

      {riskRows.length > 0 ? (
        <div className='overflow-x-auto p-3 eaudit-scroll'>
          <table className='min-w-full border border-gray-200 dark:border-gray-700 rounded-lg text-xs'>
            <thead>
              <tr className='bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'>
                {columns.map((col) => (
                  <th key={col} className='px-3 py-2 text-left font-semibold border-b border-gray-200 dark:border-gray-700 whitespace-nowrap'>
                    {col.charAt(0).toUpperCase() + col.slice(1).replace(/_/g, ' ')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {riskRows.map((row, idx) => (
                <tr key={idx} className='border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/40'>
                  {columns.map((col) => {
                    const rawVal = row[col] === null || row[col] === undefined ? '-' : String(row[col]);
                    const lowerCol = col.toLowerCase();
                    const isBadgeCol = lowerCol.includes('critic') || lowerCol.includes('niveau') || lowerCol.includes('grav') || lowerCol.includes('probab') || lowerCol.includes('risque_net') || lowerCol.includes('evaluation');
                    return (
                      <td key={col} className='px-3 py-2 text-gray-800 dark:text-gray-200 align-top'>
                        {isBadgeCol && rawVal !== '-' ? <span className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold ${getRiskBadgeClass(rawVal)}`}>{rawVal}</span> : rawVal}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className='p-4 text-xs text-gray-500 dark:text-gray-400'>Aucune donnée de risque disponible.</div>
      )}
    </div>
  );
};

export default HeatmapRisqueRenderer;
