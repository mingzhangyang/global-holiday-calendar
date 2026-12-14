import { BookOpen, ChevronDown } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from '../hooks/useI18n';
import { fetchLegalPreview } from '../services/legalPreview';

// A deliberately separate, read-only reference. These entries never enter
// the calendar grid, search index, countdowns, share links or ICS exports.
export default function LegalHolidayPreview({ year }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return <div className="border-t border-slate-200/80 dark:border-slate-800 pt-2">
    <button type="button" className="focus-ring flex items-center gap-2 w-full text-left rounded-lg px-2 py-2 text-teal-800 dark:text-teal-300 font-semibold"
      aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(value => !value)}>
      <BookOpen size={16} aria-hidden="true" className="shrink-0" />
      <span className="flex-1">{t('legalPreview.title')} · {year}</span>
      <ChevronDown size={16} aria-hidden="true" className={open ? 'rotate-180' : ''} />
    </button>
    {open && <div id={panelId}><PreviewContent year={year} /></div>}
  </div>;
}

function PreviewContent({ year }) {
  const { t } = useTranslation();
  const [state, setState] = useState({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    fetchLegalPreview(year, request.signal).then(data => {
      if (!request.signal.aborted) setState({ status: 'ready', data });
    }).catch(() => {
      if (!request.signal.aborted) setState({ status: 'failed' });
    });
    return () => request.abort();
  }, [year, retry]);
  return <section className="space-y-3 px-2 pb-2" aria-label={t('legalPreview.title')}>
    <p className="text-amber-800 dark:text-amber-200">{t('legalPreview.notice')}</p>
    {state.status === 'loading' && <p role="status">{t('calendar.loading')}</p>}
    {state.status === 'failed' && <p role="alert">{t('legalPreview.unavailable')} <button type="button"
      className="underline font-medium focus-ring" onClick={() => { setState({ status: 'loading' }); setRetry(value => value + 1); }}>{t('errors.retry')}</button></p>}
    {state.status === 'ready' && <>
      <div className="max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800" tabIndex={0} role="region" aria-label={t('legalPreview.dates')}>
        <table className="min-w-[30rem] w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
            <tr>{['holiday', 'nominal', 'statute', 'manual'].map(key => <th key={key} scope="col" className="px-3 py-2 font-semibold">{t('legalPreview.' + key)}</th>)}</tr>
          </thead>
          <tbody>
            {state.data.events.map(row => <tr key={row.key} className={'border-t border-slate-200/80 dark:border-slate-800 ' + (row.dateDisagreement ? 'bg-amber-50 dark:bg-amber-950/30' : '')}>
              <th scope="row" className="px-3 py-2 font-medium">{row.name}{row.dateDisagreement && <span className="block text-xs text-amber-800 dark:text-amber-200">{t('legalPreview.difference')}</span>}</th>
              {[row.nominalDate, row.statuteDate, row.manualDate].map((date, index) => <td key={index} className="px-3 py-2 whitespace-nowrap tabular-nums"><time dateTime={date}>{date}</time></td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
      <div className="space-y-1">
        <p className="font-medium">{t('legalPreview.sources')} · <time dateTime={state.data.checkedOn}>{state.data.checkedOn}</time></p>
        <ul className="space-y-1">{state.data.sources.map(source => <li key={source.id}><a href={source.url} target="_blank" rel="noopener noreferrer" className="underline break-words">{source.authority} — {source.document}</a></li>)}</ul>
      </div>
    </>}
  </section>;
}
