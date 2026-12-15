import { describe, it, expect } from 'vitest';
import {
  getHolidayCountryLabel,
  getHolidayDisplayName,
  getHolidayPlaceLabel,
  getHolidayRegionLabel,
  getHolidaySecondaryName
} from './holidayDisplay';

const chineseNewYear = {
  name: 'Chinese New Year',
  localName: '春节',
  countryCode: 'CN',
  countryCodes: ['CN']
};

describe('holiday naming', () => {
  it('uses the local name when the reader can read it', () => {
    expect(getHolidayDisplayName(chineseNewYear, 'zh-CN')).toBe('春节');
    expect(getHolidayDisplayName({ name: 'Christmas Day', localName: 'Weihnachten', countryCode: 'DE' }, 'de'))
      .toBe('Weihnachten');
  });

  it('falls back to the English name for other languages', () => {
    expect(getHolidayDisplayName(chineseNewYear, 'en')).toBe('Chinese New Year');
    expect(getHolidayDisplayName(chineseNewYear, 'fr')).toBe('Chinese New Year');
  });

  it('offers the other name as a subtitle, and nothing when they match', () => {
    expect(getHolidaySecondaryName(chineseNewYear, 'en')).toBe('春节');
    expect(getHolidaySecondaryName({ name: 'Boxing Day', localName: 'Boxing Day', countryCode: 'GB' }, 'en')).toBe('');
  });

  it('lists the countries a merged holiday belongs to', () => {
    expect(getHolidayCountryLabel({ countryCodes: ['US', 'GB'] }, 'en')).toBe('United States, United Kingdom');
    expect(getHolidayCountryLabel({ countryCodes: ['US', 'GB', 'FR', 'DE'] }, 'en'))
      .toBe('United States, United Kingdom +2');
  });
});

describe('regional holidays in the country-wide view', () => {
  const georgia = { name: "Washington's Birthday", date: '2026-12-24', countryCode: 'US', countryCodes: ['US'], global: false, jurisdictions: ['US/GA'] };

  it('names the subdivision beside the country', () => {
    expect(getHolidayRegionLabel(georgia)).toBe('Georgia');
    expect(getHolidayPlaceLabel(georgia, 'en')).toBe('United States · Georgia');
  });

  it('shortens a long subdivision list', () => {
    expect(getHolidayRegionLabel({ ...georgia, jurisdictions: ['US/AL', 'US/GA', 'US/TX'] })).toBe('Alabama, Georgia +1');
  });

  it('adds nothing for a nationwide holiday, a selected region or a merged entry', () => {
    expect(getHolidayPlaceLabel({ ...georgia, global: true, jurisdictions: ['US'] }, 'en')).toBe('United States');
    expect(getHolidayRegionLabel({ ...georgia, jurisdiction: 'US/GA' })).toBe('');
    expect(getHolidayRegionLabel({ ...georgia, countryCodes: ['US', 'CA'] })).toBe('');
  });
});
