import { BadgeCheck } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';
import { getCountryDisplayName } from '../services/countryService';
import { regionPathLabel } from '../services/regionalCalendar';

export default function DataQualityNotice({ qualityByCountry = {}, onRetry }) {
  const { t, language } = useTranslation();
  const review = Object.entries(qualityByCountry).filter(([, quality]) => quality.status !== 'complete' && quality.regionReview);
  const incomplete = Object.entries(qualityByCountry).filter(([, quality]) => quality.status !== 'complete' && !quality.regionReview);
  const official = Object.entries(qualityByCountry).filter(([, quality]) => quality.officialScope);
  if (!incomplete.length && !official.length && !review.length) return null;
  return (<>
    {official.length > 0 && <div role="status" className="space-y-1 px-1 text-xs leading-5 text-slate-600 dark:text-slate-400">
      {official.map(([code, quality]) => (
        <p key={code} className="flex items-start gap-2">
          <BadgeCheck size={15} className="mt-0.5 shrink-0 text-teal-700 dark:text-teal-400" aria-hidden="true" />
          <span>{quality.officialScope.path}: {t(`official.${quality.officialScope.basis}`)} · {t(quality.officialScope.projected ? 'official.projected' : 'official.reviewed')}</span>
        </p>
      ))}
    </div>}
    {review.map(([code, quality]) => (
      <div key={code} role="status" className="rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
        <p className="font-semibold">{regionPathLabel(quality.regionReview.path)}: {t('quality.regionReview')}</p>
        <p className="mt-1">{t(quality.status === 'partial' ? 'quality.regionPartial' : 'quality.regionBlocked')}</p>
        <p className="mt-1 text-xs">{t('quality.regionIssueCount', { count: quality.regionReview.issueCount })}</p>
      </div>
    ))}
    {incomplete.length > 0 && (
    <div role="status" className="rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <p className="font-semibold">{t('quality.incomplete')}</p>
      <ul className="mt-1 space-y-1">
        {incomplete.map(([code, quality]) => (
          <li key={code}>
            {getCountryDisplayName(code, language)}: {t(`quality.${quality.status}`)}
            {quality.status === 'stale' && quality.updatedAt && Number.isFinite(Date.parse(quality.updatedAt))
              ? ` (${new Date(quality.updatedAt).toLocaleString(language)})` : ''}
          </li>
        ))}
      </ul>
      {onRetry && <button type="button" onClick={onRetry} className="mt-2 underline font-medium">{t('errors.retry')}</button>}
    </div>)}
  </>);
}
