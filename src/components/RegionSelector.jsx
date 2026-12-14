import { CalendarPlus, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../hooks/useI18n';
import { buildSubscriptionUrl, checkSubscription, fetchRegionInventory, regionPathLabel } from '../services/regionalCalendar';
import { isCalendarBasis } from '../../shared/calendar-basis.js';
import LegalHolidayPreview from './LegalHolidayPreview';

// One compact control in the results area, usable before the calendar on phones.
export default function RegionSelector({ country, year, scope, jurisdiction, invalid, onChange, calendarBasis = null, onBasisChange, quality }) {
  const { t } = useTranslation();
  const [inventory, setInventory] = useState({ key: '', paths: [], status: 'loading' });
  const [retry, setRetry] = useState(0);
  const [subscription, setSubscription] = useState({ url: '', status: 'idle' });
  const controller = useRef(null);
  const key = `${country}:${year}:${retry}`;
  const current = inventory.key === key ? inventory : { paths: [], status: 'loading' };
  // Pin even the automatic choice when multiple reviewed authorities exist.
  const feedBasis = calendarBasis || (scope === 'public' && quality?.officialScopes?.length > 1 &&
    isCalendarBasis(quality.officialScope?.basis) ? quality.officialScope.basis : null);
  const feed = country && !invalid ? buildSubscriptionUrl(country, scope, jurisdiction, undefined, feedBasis) : '';
  const status = subscription.url === feed ? subscription.status : 'idle';

  useEffect(() => {
    if (!country || invalid) return undefined;
    const request = new AbortController();
    fetchRegionInventory(country, year, request.signal).then(paths => {
      if (!request.signal.aborted) setInventory({ key, paths, status: 'ready' });
    }).catch(() => {
      if (!request.signal.aborted) setInventory({ key, paths: [], status: 'failed' });
    });
    return () => request.abort();
  }, [country, year, key, invalid]);

  useEffect(() => {
    setSubscription({ url: feed, status: 'idle' });
    return () => controller.current?.abort();
  }, [feed]);
  const verifyFeed = async () => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setSubscription({ url: feed, status: 'checking' });
    const ok = await checkSubscription(feed, request.signal);
    if (!request.signal.aborted) setSubscription({ url: feed, status: ok ? 'ready' : 'failed' });
  };

  if (invalid) return <div role="alert" className="surface-card rounded-2xl p-3 text-sm">
    <p>{t('region.invalid')}</p>
    <button type="button" className="underline font-medium mt-1" onClick={() => onChange(null)}>{t('region.countryDefault')}</button>
  </div>;
  if (!country) return null;
  const paths = current.paths;
  const knownBasis = quality?.officialScope?.basis;
  // A verified path/year advertises its available authorities, default first.
  // Retain an explicit unavailable selection so users can deliberately switch.
  const basisOptions = [...new Set([...(quality?.officialScopes ?? []).map(scope => scope.basis),
    knownBasis, calendarBasis].filter(isCalendarBasis))];
  return <div className="surface-card rounded-2xl px-3 py-2 sm:px-4 text-sm space-y-2">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label className="inline-flex items-center gap-1.5 font-medium" htmlFor="holiday-region"><MapPin size={16} aria-hidden="true" />{t('region.label')}</label>
      <select id="holiday-region" className="focus-ring min-w-0 max-w-full flex-1 sm:flex-none rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" value={jurisdiction || ''} onChange={event => onChange(event.target.value || null)}>
        <option value="">{t('region.countryDefault')}</option>
        {jurisdiction && !paths.includes(jurisdiction) && <option value={jurisdiction}>{regionPathLabel(jurisdiction)}</option>}
        {paths.map(path => <option value={path} key={path}>{regionPathLabel(path)}</option>)}
      </select>
      {current.status === 'loading' && <span role="status">{t('region.loading')}</span>}
      {current.status === 'failed' && <button type="button" className="underline" onClick={() => setRetry(value => value + 1)}>{t('region.inventoryUnavailable')} · {t('errors.retry')}</button>}
      {current.status === 'ready' && paths.length === 0 && <span>{t('region.noRegions')}</span>}
      <button type="button" className="focus-ring inline-flex items-center gap-2 rounded-lg px-2 py-2 font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950 ml-auto" disabled={status === 'checking'} onClick={verifyFeed}><CalendarPlus size={16} aria-hidden="true" />{t(status === 'checking' ? 'region.checking' : 'region.subscribe')}</button>
    </div>
    {jurisdiction && basisOptions.length > 0 && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label htmlFor="holiday-calendar-basis" className="font-medium">{t('region.basis')}</label>
      <select id="holiday-calendar-basis" className="focus-ring min-w-0 max-w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" value={calendarBasis || ''} onChange={event => onBasisChange(event.target.value || null)}>
        <option value="">{t('region.basisAuto')}</option>
        {basisOptions.map(basis => <option value={basis} key={basis}>{t(`official.${basis}`)}</option>)}
      </select>
    </div>}
    {calendarBasis && <p className="text-slate-600 dark:text-slate-400">{t('region.basisHelp')}</p>}
    {calendarBasis && quality && quality.status !== 'complete' && <p role="status" className="text-amber-800 dark:text-amber-200">{t('region.basisUnavailable')}</p>}
    {jurisdiction && !calendarBasis && <p className="text-amber-800 dark:text-amber-200" role="status">{t('official.mixed')} {scope === 'all' && t('region.extended')}</p>}
    {jurisdiction === 'US/MD' && [2026, 2027].includes(year) && <LegalHolidayPreview key={year} year={year} />}
    {status === 'failed' && <p role="alert" className="text-amber-800 dark:text-amber-200">{t('region.feedUnavailable')}</p>}
    {status === 'ready' && <div className="space-y-1">
      <label htmlFor="holiday-feed-url">{t('region.feedHelp')}</label>
      <input id="holiday-feed-url" readOnly value={feed} onFocus={event => event.target.select()} className="focus-ring block w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs" />
      <a className="underline font-medium" href={feed.replace(/^https?:/, 'webcal:')}>{t('region.openFeed')}</a>
    </div>}
  </div>;
}
