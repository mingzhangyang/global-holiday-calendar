// Indexable translations are explicit country/year pairs, not the Cartesian
// product of the eight interactive languages and all calendar routes.
export const ANNUAL_LOCALES = Object.freeze({ FR: 'fr', JP: 'ja', CN: 'zh-CN' });
export const LOCALE_NAMES = Object.freeze({ en: 'English', fr: 'Français', ja: '日本語', 'zh-CN': '简体中文' });

export function annualLocalePath(code, year, language = 'en') {
  const base = `/${code.toLowerCase()}/${year}`;
  if (language === 'en') return base;
  if (!Object.hasOwn(ANNUAL_LOCALES, code) || ANNUAL_LOCALES[code] !== language) throw new Error('Unsupported annual locale');
  return `/${language.toLowerCase()}${base}`;
}

export function annualAlternates(code, year) {
  if (!Object.hasOwn(ANNUAL_LOCALES, code)) return [];
  return ['en', ANNUAL_LOCALES[code]].map(language => ({ language, path: annualLocalePath(code, year, language), name: LOCALE_NAMES[language] }));
}

export function localizedAnnualDiscovery(paths) {
  return paths.flatMap(({ code, year }) => annualAlternates(code, year).filter(item => item.language !== 'en'));
}

export const DIRECTORY_PATH = '/calendars';
