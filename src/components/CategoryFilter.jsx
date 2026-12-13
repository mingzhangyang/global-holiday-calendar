import React from 'react';
import { useTranslation } from '../hooks/useI18n';
import { CATEGORIES } from '../utils/categoryUtils';

const CategoryFilter = ({ selectedCategory = 'all', onCategoryChange }) => {
  const { t } = useTranslation();

  const handleKeyDown = (event) => {
    const buttons = Array.from(event.currentTarget.querySelectorAll('[role="radio"]'));
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    let next = index;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': next = (index + 1) % buttons.length; break;
      case 'ArrowLeft':
      case 'ArrowUp': next = (index - 1 + buttons.length) % buttons.length; break;
      case 'Home': next = 0; break;
      case 'End': next = buttons.length - 1; break;
      default: return;
    }
    event.preventDefault();
    onCategoryChange(CATEGORIES[next].id);
    buttons[next]?.focus();
  };

  return (
    <div
      className="flex items-center max-w-full gap-1 overflow-x-auto p-1 [scrollbar-width:none]"
      role="radiogroup"
      aria-label={t('categoryFilter.title')}
      onKeyDown={handleKeyDown}
    >
      {CATEGORIES.map((cat) => {
        const isSelected = selectedCategory === cat.id;
        const Icon = cat.icon;
        return (
          <button
            key={cat.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onCategoryChange(cat.id)}
            className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-2.5 py-1.5 text-xs sm:text-sm font-medium transition-all whitespace-nowrap focus-ring ${
              isSelected
                ? 'bg-teal-800 text-white shadow-sm border border-teal-800 dark:bg-teal-700'
                : 'bg-white/80 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/80 hover:bg-white dark:hover:bg-slate-800'
            }`}
          >
            <Icon size={14} aria-hidden="true" className={isSelected ? 'text-teal-100' : 'text-slate-500 dark:text-slate-400'} />
            <span>{t(cat.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
};

export default React.memo(CategoryFilter);
