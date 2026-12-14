import React, { useEffect, useRef } from 'react';
import {
  Settings, ChevronDown, Calendar, List, Sun, Moon, Monitor, Check, Info, ChevronRight, LoaderCircle
} from 'lucide-react';
import { useI18n } from '../hooks/useI18n';

const VIEW_OPTIONS = [
  { value: 'calendar', icon: Calendar, label: 'listView.calendarView' },
  { value: 'list', icon: List, label: 'listView.listView' }
];

const THEME_ICONS = { light: Sun, dark: Moon, system: Monitor };

function SettingsGroup({ label, children }) {
  return (
    <div role="group" aria-label={label} className="space-y-2 border-b border-slate-200/80 px-3 py-3 dark:border-slate-800">
      <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </div>
      {children}
    </div>
  );
}

function Choice({ selected, onClick, icon: Icon, children, controls, lang, pending = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      aria-controls={controls}
      aria-busy={pending || undefined}
      lang={lang}
      className={
        'focus-ring flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-center text-xs leading-tight transition-colors sm:text-sm ' +
        (selected
          ? 'border-teal-300 bg-teal-50 font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-200'
          : 'border-transparent text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800')
      }
    >
      {Icon && <Icon size={15} className="shrink-0" aria-hidden="true" />}
      <span className="min-w-0 break-words">{children}</span>
      {pending ? <LoaderCircle size={14} className="shrink-0 animate-spin" aria-hidden="true" /> :
        selected && !Icon && <Check size={14} className="shrink-0" aria-hidden="true" />}
    </button>
  );
}

// A disclosure, not an ARIA menu: the panel contains native buttons,
// grouped preferences and a checkbox, with ordinary Tab navigation.
export default function DesktopSettingsMenu({
  isOpen, onOpenChange, triggerRef, currentView, onViewChange,
  appearance, classicPostcard, onPostcardChange, onOpenAbout
}) {
  const rootRef = useRef(null);
  const { translate: t, language, pendingLanguage, supportedLanguages, changeLanguage } = useI18n();
  const { theme, setTheme, themes } = appearance;

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDown = event => {
      if (!rootRef.current?.contains(event.target)) onOpenChange(false);
    };
    const handleKeyDown = event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      triggerRef.current?.focus();
      onOpenChange(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onOpenChange, triggerRef]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          onOpenChange(false);
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={t('navigation.settings')}
        aria-expanded={isOpen}
        aria-controls="desktop-settings-panel"
        onClick={() => onOpenChange(open => !open)}
        className={
          'focus-ring flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium shadow-sm transition-colors ' +
          (isOpen
            ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200'
            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800')
        }
      >
        <Settings size={17} aria-hidden="true" />
        <span>{t('navigation.settings')}</span>
        <ChevronDown size={14} aria-hidden="true" className={'transition-transform ' + (isOpen ? 'rotate-180' : '')} />
      </button>

      {isOpen && (
        <div
          id="desktop-settings-panel"
          role="region"
          aria-label={t('navigation.settings')}
          className="absolute right-0 top-full z-20 mt-2 max-h-[min(32rem,calc(100dvh_-_9rem))] w-[22rem] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <SettingsGroup label={t('listView.viewToggle')}>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-50 p-1 dark:bg-slate-800/60">
              {VIEW_OPTIONS.map(({ value, icon, label }) => (
                <Choice key={value} selected={currentView === value} onClick={() => onViewChange(value)} icon={icon} controls="main-view">
                  {t(label)}
                </Choice>
              ))}
            </div>
          </SettingsGroup>

          <SettingsGroup label={t('theme.title')}>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-50 p-1 dark:bg-slate-800/60">
              {themes.map(value => (
                <Choice key={value} selected={theme === value} onClick={() => setTheme(value)} icon={THEME_ICONS[value]}>
                  {t('theme.' + value)}
                </Choice>
              ))}
            </div>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                className="focus-ring size-4 shrink-0 accent-teal-700"
                checked={classicPostcard}
                onChange={event => onPostcardChange(event.target.checked)}
              />
              {t('theme.classicPostcard')}
            </label>
          </SettingsGroup>

          <SettingsGroup label={t('language.selector')}>
            <div className="grid grid-cols-2 gap-1">
              {supportedLanguages.map(({ code, name }) => (
                <Choice
                  key={code}
                  selected={language === code}
                  pending={pendingLanguage === code}
                  onClick={() => { void changeLanguage(code); }}
                  lang={code}
                >
                  {name}
                </Choice>
              ))}
            </div>
          </SettingsGroup>

          <button
            type="button"
            onClick={() => {
              // About's lazy dialog must capture a mounted, visible opener.
              triggerRef.current?.focus();
              onOpenChange(false);
              onOpenAbout();
            }}
            className="focus-ring flex w-full items-center gap-2 rounded-xl px-3 py-3 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Info size={17} className="shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span className="flex-1">{t('about.button')}</span>
            <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
