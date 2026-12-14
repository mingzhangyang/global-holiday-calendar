import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Globe } from 'lucide-react';
import { useTranslation } from '../hooks/useI18n';
import { useFocusTrap } from '../hooks/useFocusTrap';

const AboutModal = ({ isOpen, onClose, getFallbackFocus }) => {
  const { t } = useTranslation();
  const containerRef = useFocusTrap(isOpen, onClose, getFallbackFocus);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previousOverflow; };
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div ref={containerRef} role="dialog" aria-modal="true" aria-label={t('about.title')} className="surface-card-strong w-full max-w-2xl max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl sm:max-h-[90vh] sm:rounded-[28px]" onClick={(event) => event.stopPropagation()}>
        <div className="sm:hidden flex justify-center pt-2">
          <div className="h-1.5 w-12 rounded-full bg-slate-300 dark:bg-slate-700" aria-hidden="true" />
        </div>
        {/* Header */}
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 bg-white/85 dark:bg-slate-900/90 px-4 py-3 backdrop-blur-xl sm:p-6">
          <h2 className="flex items-center space-x-2 pr-3 text-lg font-semibold text-slate-900 dark:text-white sm:text-xl">
            <Globe className="text-teal-500 shrink-0" size={24} aria-hidden="true" />
            <span>{t('about.title')}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label={t('common.close')}
          >
            <X size={24} aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-6">
          <div className="space-y-5 text-slate-700 dark:text-slate-300">
            <p className="text-sm sm:text-base leading-relaxed">
              {t('about.description')}
            </p>
            
            <div className="surface-card-muted rounded-2xl p-4">
              <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">
                {t('about.howToUse')}
              </h3>
              <ul className="list-disc list-inside space-y-2 ml-2 sm:ml-4 text-sm leading-relaxed">
                {t('about.usage').map((instruction, index) => (
                  <li key={index} className="leading-relaxed">{instruction}</li>
                ))}
              </ul>
            </div>
            
            <div className="surface-card-muted rounded-2xl p-4">
              <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">
                {t('about.dataSource')}
              </h3>
              <p className="text-sm leading-relaxed">{t('about.dataSourceBody')}</p>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <a className="focus-ring rounded text-teal-700 underline dark:text-teal-300" href="https://github.com/commenthol/date-holidays" target="_blank" rel="noopener noreferrer">date-holidays</a>
                <a className="focus-ring rounded text-teal-700 underline dark:text-teal-300" href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0</a>
                <a className="focus-ring rounded text-teal-700 underline dark:text-teal-300" href="/data/ATTRIBUTION.txt" target="_blank" rel="noopener noreferrer">Attribution</a>
              </p>
            </div>

            <div className="soft-divider border-t pt-4">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t('legend.note')}
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 p-4 sm:p-6">
          <button
            type="button"
            onClick={onClose}
            className="accent-button focus-ring w-full rounded-2xl px-4 py-2.5 font-medium sm:w-auto"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default AboutModal;