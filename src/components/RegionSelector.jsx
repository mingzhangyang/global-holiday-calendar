import { CalendarPlus, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../hooks/useI18n';
import { buildSubscriptionUrl, checkSubscription, fetchRegionInventory, fetchRegionalYear, regionPathLabel } from '../services/regionalCalendar';
import { isCalendarBasis } from '../../shared/calendar-basis.js';
import LegalHolidayPreview from './LegalHolidayPreview';
import { rollingSubscriptionBases } from '../services/subscriptionBasis.js';

// One compact control in the results area, usable before the calendar on phones.
export default function RegionSelector({ country, year, scope, jurisdiction, invalid, onChange, calendarBasis = null, onBasisChange, quality }) {
  const { t, language } = useTranslation();
  const [inventory, setInventory] = useState({ key: '', paths: [], status: 'loading' });
  const [retry, setRetry] = useState(0);
  const [subscription, setSubscription] = useState({ key: '', url: '', status: 'idle', bases: [], basis: null, pendingYear: null, projectedYears: [] });
  const controller = useRef(null);
  const key = `${country}:${year}:${retry}`;
  const current = inventory.key === key ? inventory : { paths: [], status: 'loading' };
  // The selection key excludes the displayed year and its quality metadata.
  const feed = country && !invalid ? buildSubscriptionUrl(country, scope, jurisdiction, undefined, calendarBasis) : '';
  const currentSubscription = subscription.key === feed ? subscription : { status: 'idle', bases: [], basis: null, url: '' };
  const status = currentSubscription.status;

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
    setSubscription({ key: feed, url: '', status: 'idle', bases: [], basis: null });
    return () => controller.current?.abort();
  }, [feed]);
  const verifyFeed = async (requestedBasis = null) => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    let basis = calendarBasis || requestedBasis;
    let bases = requestedBasis ? currentSubscription.bases : [];
    const update = (status, url = '', pendingYear = null, projectedYears = []) => {
      if (!request.signal.aborted) setSubscription({ key: feed, url, status, bases, basis, pendingYear, projectedYears });
    };
    update('checking');
    if (!basis && jurisdiction && scope === 'public') {
      const start = new Date().getUTCFullYear();
      const results = await Promise.all([start, start + 1].map(year =>
        fetchRegionalYear(year, country, jurisdiction, 'public', false)));
      if (request.signal.aborted) return;
      const choices = rollingSubscriptionBases(results.map(result => result.quality));
      if (choices !== null) {
        bases = choices;
        if (!bases.length) return update('failed');
        basis = bases[0];
      }
    }
    const url = buildSubscriptionUrl(country, scope, jurisdiction, undefined, basis);
    update('checking');
    const { ok, pendingYear, projectedYears } = await checkSubscription(url, request.signal);
    update(ok ? 'ready' : 'failed', ok ? url : '', pendingYear, projectedYears);
  };

  if (invalid) return <div role="alert" className="surface-card rounded-2xl p-3 text-sm">
    <p>{t('region.invalid')}</p>
    <button type="button" className="underline font-medium mt-1" onClick={() => onChange(null)}>{t('region.countryDefault')}</button>
  </div>;
  if (!country) return null;
  const paths = current.paths;
  const knownBasis = quality?.officialScope?.basis;
  // Dates calculated from the rules, awaiting official confirmation.
  const projected = quality?.officialScope?.projected === true;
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
      <button type="button" className="focus-ring inline-flex items-center gap-2 rounded-lg px-2 py-2 font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950 ml-auto" disabled={status === 'checking'} onClick={() => verifyFeed(currentSubscription.basis)}><CalendarPlus size={16} aria-hidden="true" />{t(status === 'checking' ? 'region.checking' : 'region.subscribe')}</button>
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
    {jurisdiction && (projected || !calendarBasis) && <p className="text-amber-800 dark:text-amber-200" role="status">{t(projected ? 'region.projected' : 'official.mixed', { year })} {scope === 'all' && t('region.extended')}</p>}
    {jurisdiction === 'US/MD' && [2026, 2027].includes(year) && <LegalHolidayPreview key={year} year={year} />}
    {currentSubscription.bases.length > 0 && <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label htmlFor="holiday-feed-basis" className="font-medium">{t('region.subscribe')} · {t('region.basis')}</label>
      <select id="holiday-feed-basis" className="focus-ring min-w-0 max-w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" disabled={status === 'checking'} value={currentSubscription.basis} onChange={event => verifyFeed(event.target.value)}>
        {currentSubscription.bases.map(basis => <option value={basis} key={basis}>{t(`official.${basis}`)}</option>)}
      </select>
    </div>}
    {status === 'failed' && <p role="alert" className="text-amber-800 dark:text-amber-200">{t('region.feedUnavailable')}</p>}
    {status === 'ready' && <div className="space-y-1">
      {currentSubscription.pendingYear && <p role="status" className="text-amber-800 dark:text-amber-200">{t('region.feedPending', { year: currentSubscription.pendingYear - 1, next: currentSubscription.pendingYear })}</p>}
      {currentSubscription.projectedYears.length > 0 && <p role="status" className="text-amber-800 dark:text-amber-200">{t('region.feedProjected', { years: new Intl.ListFormat(language).format(currentSubscription.projectedYears.map(String)) })}</p>}
      <label htmlFor="holiday-feed-url">{t('region.feedHelp')}</label>
      <input id="holiday-feed-url" readOnly value={currentSubscription.url} onFocus={event => event.target.select()} className="focus-ring block w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-xs" />
      <a className="underline font-medium" href={currentSubscription.url.replace(/^https?:/, 'webcal:')}>{t('region.openFeed')}</a>
    </div>}
  </div>;
}
