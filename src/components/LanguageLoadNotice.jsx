import { useI18n } from '../hooks/useI18n';

// A single live region outside both the desktop selector and the mobile menu.
// Leave it mounted so a failure can be announced even if no menu was opened.
export default function LanguageLoadNotice() {
  const { translate: t, failedLanguage, changeLanguage, getLanguageDisplayName } = useI18n();

  // Some browsers cache a failed dynamic-module fetch for this document.
  // Reload in a fresh module graph, preserving the other URL parameters.
  const reloadFailedLanguage = () => {
    if (!failedLanguage) return;
    const url = new URL(window.location.href);
    url.searchParams.set('lang', failedLanguage);
    if (url.href === window.location.href) window.location.reload();
    else window.location.assign(url.href);
  };

  return (
    <div className={failedLanguage
      ? 'relative z-20 mx-auto mb-2 flex max-w-[76rem] flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
      : 'sr-only'}>
      <p role="status">
        {failedLanguage ? t('language.loadFailed', { language: getLanguageDisplayName(failedLanguage) }) : ''}
      </p>
      {failedLanguage && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <button type="button" className="focus-ring min-h-11 font-medium underline sm:min-h-9" onClick={() => changeLanguage(failedLanguage)}>
            {t('errors.retry')}
          </button>
          <button type="button" className="focus-ring min-h-11 font-medium underline sm:min-h-9" onClick={reloadFailedLanguage}>
            {t('language.reload')}
          </button>
        </div>
      )}
    </div>
  );
}
