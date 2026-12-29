import type { CulturalInfo, HolidayLike } from '../types';
import { CONTENT_PACKS, CURATED_CULTURAL_INFO } from '../data/holidayContentPacks';
import { SOLAR_TERM_DESCRIPTIONS, SOLAR_TERM_NAMES, SOLAR_TERM_LOCAL_KEYS } from '../data/solarTermContent';

export interface HolidayContent {
  description?: string;
  culturalInfo?: CulturalInfo;
  originalDescription?: string;
  originalCulturalInfo?: CulturalInfo;
  originalLabel: string;
  sourceLabel: string;
}

function hasOwn<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

export function getContentLanguage(language = 'en'): string {
  return Object.hasOwn(CONTENT_PACKS, language) ? language : 'en';
}

// A stable calculated sourceKey is the primary identifier. Only the explicitly
// identified Chinese solar-term source may use the legacy local-name fallback.
// Never identify an ordinary Qingming public holiday by its display name alone.
export function getSolarTermKey(holiday: HolidayLike): string | undefined {
  if (holiday.countryCode !== 'CN' || holiday.officialEvidence || holiday.legalNature === 'statutory' || holiday.legalNature === 'bank' ||
      (holiday.source !== 'solar-term-calculation' && holiday.subtype !== 'solar-term')) return undefined;
  const key = holiday.sourceKey;
  if (key && hasOwn(SOLAR_TERM_DESCRIPTIONS.en, key)) return key;
  return hasOwn(SOLAR_TERM_LOCAL_KEYS, holiday.localName || '');
}

export function getSolarTermLocalizedName(holiday: HolidayLike, language: string): string | undefined {
  const key = getSolarTermKey(holiday);
  const names = hasOwn(SOLAR_TERM_NAMES, language);
  return key && names ? hasOwn(names, key) : undefined;
}

function isGeneratedDescription(holiday: HolidayLike): boolean {
  const name = holiday.name;
  const country = holiday.country;
  if (!name || !country || !holiday.description) return false;
  const where = holiday.global ? country : `parts of ${country}`;
  return holiday.description === `${name} is a public holiday in ${where}.` ||
    holiday.description === `${name} is listed as a bank holiday in ${where}; it is not included in the default public calendar.` ||
    holiday.description === `${name} is observed in ${where}.` ||
    (Boolean(holiday.jurisdiction) && holiday.description ===
      `Rule-predicted calendar entry for ${holiday.jurisdiction}; not officially confirmed.`);
}

/**
 * Pure presentation projection. The raw record remains canonical for
 * identity, source verification, sharing, API caches and subscriptions.
 * Never pass foreign-language source prose off as a translation: unknown
 * prose stays available under an explicitly labeled original-text disclosure.
 */
export function getHolidayContent(holiday: HolidayLike, language = 'en'): HolidayContent {
  const lang = getContentLanguage(language);
  const pack = CONTENT_PACKS[lang];
  const labels = { originalLabel: pack.original, sourceLabel: pack.source };
  const termKey = getSolarTermKey(holiday);
  if (termKey) {
    const text = SOLAR_TERM_DESCRIPTIONS[lang][termKey];
    return {
      ...labels,
      description: `${pack.solarContext} ${text} ${pack.solarNonstatutory}`,
      // The richer localized introduction supplements the source record; it
      // does not replace its cultural significance or traditional practices.
      culturalInfo: lang === 'en'
        ? { ...holiday.culturalInfo, origin: pack.solarOrigin }
        : { origin: pack.solarOrigin },
      originalCulturalInfo: lang !== 'en' ? holiday.culturalInfo : undefined
    };
  }

  const source = holiday.source;
  let calculated: string | undefined;
  if (source === 'astronomical-calculation') {
    calculated = holiday.sourceKey === 'march' || holiday.sourceKey === 'september' ||
      (!holiday.sourceKey && /equinox/i.test(holiday.name || '')) ? pack.equinox : pack.solstice;
  } else if (source === 'japanese-calendar') calculated = pack.japanese;
  else if (source === 'indian-calendar') calculated = pack.indian;
  else if (source === 'celtic-calendar') calculated = pack.celtic;
  else if (source === 'nordic-calendar') calculated = pack.nordic;

  const evidence = holiday.officialEvidence;
  const regionalOnly = holiday.global === false && !holiday.jurisdiction;
  const neutral = evidence
    ? (evidence.status === 'outside-reviewed-scope' ? pack.excluded : evidence.status === 'rule-projected' ? pack.projected : pack.official)
    : holiday.verification === 'rule-predicted' && holiday.jurisdiction ? pack.predicted
      : holiday.legalNature === 'statutory' ? (regionalOnly ? pack.regionalStatutory : pack.statutory)
        : holiday.legalNature === 'bank' ? (regionalOnly ? pack.regionalBank : pack.bank) : (regionalOnly ? pack.regionalOther : pack.other);
  // Preserve explicitly sourced descriptions in English. For other languages
  // use a localized neutral summary and make unknown text available verbatim.
  const description = evidence ? (lang === 'en' ? holiday.description || neutral : neutral)
    : calculated || (lang === 'en' && holiday.description ? holiday.description : neutral);
  const originalDescription = lang !== 'en' && holiday.description &&
    (evidence || (!calculated && !isGeneratedDescription(holiday))) ? holiday.description : undefined;

  const info = holiday.culturalInfo;
  const signature = info?.significance;
  const translated = signature && lang !== 'en' && hasOwn(CURATED_CULTURAL_INFO[lang], signature);
  return {
    ...labels,
    description,
    culturalInfo: lang === 'en' ? info : translated || undefined,
    originalDescription,
    originalCulturalInfo: lang !== 'en' && info && !translated ? info : undefined
  };
}

export function getHolidayExportDescription(holiday: HolidayLike, language = 'en'): string {
  const content = getHolidayContent(holiday, language);
  const original = [content.originalDescription, ...Object.values(content.originalCulturalInfo || {})].filter(Boolean);
  return [content.description, original.length ? `${content.originalLabel}:\n${original.join('\n')}` : '']
    .filter(Boolean).join('\n\n');
}
