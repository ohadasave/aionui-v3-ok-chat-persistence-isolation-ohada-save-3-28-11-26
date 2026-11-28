import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import rehypeRaw from 'rehype-raw';
import type { StoredMessage } from '../types';
import CiaAccordionRenderer, { type CiaSection } from './CiaAccordionRenderer';
import CiaQcmAccordionRenderer from './CiaQcmAccordionRenderer';
import HeatmapRisqueRenderer from './HeatmapRisqueRenderer';
import TableToolbarWrapper from './TableToolbarWrapper';
import LocalExcelWidget from './LocalExcelWidget';

interface MessageRendererProps {
  message: StoredMessage;
  isDark: boolean;
  onSaveTableChanges?: (messageId: string, updatedHtml?: string) => void;
}

function tryParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

const MessageRendererBase: React.FC<MessageRendererProps> = ({ message, isDark, onSaveTableChanges }) => {
  const content = message.content || '';
  const format = message.metadata?.format;

  const specialRender = useMemo(() => {
    if (content.startsWith('__CIA_ACCORDION__')) {
      const json = tryParseJson<CiaSection[]>(content.slice('__CIA_ACCORDION__'.length));
      if (json) return <CiaAccordionRenderer data={json} isDark={isDark} variant='cia' />;
    }
    if (content.startsWith('__CIA_METHODO_ACCORDION__')) {
      const json = tryParseJson<CiaSection[]>(content.slice('__CIA_METHODO_ACCORDION__'.length));
      if (json) return <CiaAccordionRenderer data={json} isDark={isDark} variant='methodo' />;
    }
    if (content.startsWith('__METHODO_REVISION_ACCORDION__')) {
      const json = tryParseJson<CiaSection[]>(content.slice('__METHODO_REVISION_ACCORDION__'.length));
      if (json) return <CiaAccordionRenderer data={json} isDark={isDark} variant='methodo' />;
    }
    if (content.startsWith('__GUIDE_COMMANDES_ACCORDION__')) {
      const raw = tryParseJson<Array<{ data?: CiaSection[] } | CiaSection>>(content.slice('__GUIDE_COMMANDES_ACCORDION__'.length));
      if (raw) {
        const first = raw[0] as { data?: CiaSection[] } | undefined;
        const sections = first && Array.isArray(first.data) ? first.data : (raw as CiaSection[]);
        return <CiaAccordionRenderer data={sections} isDark={isDark} variant='guide' />;
      }
    }
    if (content.startsWith('__CIA_QCM_ACCORDION__')) {
      const json = tryParseJson<unknown[]>(content.slice('__CIA_QCM_ACCORDION__'.length));
      if (json) return <CiaQcmAccordionRenderer data={json} isDark={isDark} />;
    }
    if (content.startsWith('__HEATMAP_RISQUE_ACCORDION__')) {
      const json = tryParseJson<unknown>(content.slice('__HEATMAP_RISQUE_ACCORDION__'.length));
      if (json) return <HeatmapRisqueRenderer data={json} isDark={isDark} />;
    }
    return null;
  }, [content, isDark]);

  if (specialRender) {
    return (
      <div className='message-item' data-eaudit-message-id={message.id} data-message-id={message.id}>
        {specialRender}
      </div>
    );
  }

  return (
    <div data-eaudit-message-id={message.id} data-message-id={message.id} className='message-item prose prose-sm sm:prose-base dark:prose-invert max-w-none break-words'>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw]}
        components={{
          table: ({ className, children, ...props }) => (
            <TableToolbarWrapper onTableModified={() => onSaveTableChanges?.(message.id)}>
              <table className={className ? `${className} min-w-full` : 'min-w-full'} {...props}>
                {children}
              </table>
            </TableToolbarWrapper>
          ),
          select: ({ children, value: _val, defaultValue, onChange: _oc, ...props }) => {
            const rawProps = props as Record<string, unknown>;
            const initialVal = typeof rawProps['data-selected-value'] === 'string' ? rawProps['data-selected-value'] : typeof defaultValue === 'string' ? defaultValue : undefined;
            return (
              <select
                {...props}
                defaultValue={initialVal}
                onChange={(e) => {
                  const sel = e.currentTarget;
                  sel.setAttribute('data-selected-value', sel.value);
                  Array.from(sel.options).forEach((opt) => {
                    if (opt.value === sel.value) opt.setAttribute('selected', 'selected');
                    else opt.removeAttribute('selected');
                  });
                  onSaveTableChanges?.(message.id);
                }}
              >
                {children}
              </select>
            );
          },
          a: ({ href, children, ...props }) => (
            <a href={href} target='_blank' rel='noopener noreferrer' className='text-[#6b1102] dark:text-[#ff6b5b] underline hover:opacity-80' {...props}>
              {children}
            </a>
          ),
        }}
      >
        {content}
      </ReactMarkdown>

      {(format === 'local_data_analyst' || format === 'local_lead_balance' || format === 'local_etat_fin') && <LocalExcelWidget format={format} method={message.metadata?.method} sampleSize={message.metadata?.sampleSize} interval={message.metadata?.interval} fixedRecords={message.metadata?.fixedRecords} monetaryColumn={message.metadata?.monetaryColumn} />}
    </div>
  );
};

const MessageRenderer = React.memo(MessageRendererBase, (prev, next) => {
  if (prev.isDark !== next.isDark) return false;
  if (prev.message.id !== next.message.id) return false;
  if (prev.message.content === next.message.content && prev.message.metadata?.format === next.message.metadata?.format) {
    return true;
  }
  const prevSync = prev.message.metadata?._domSyncedAt;
  const nextSync = next.message.metadata?._domSyncedAt;
  if (nextSync && nextSync !== prevSync) {
    return true;
  }
  return false;
});

export default MessageRenderer;
