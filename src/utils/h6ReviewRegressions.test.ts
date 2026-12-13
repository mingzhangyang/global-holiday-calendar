import { describe, expect, it } from 'vitest';
import type { HolidayLike } from '../types';
import { getChineseSolarTerms } from '../../worker/observances.js';
import { getHolidayContent, getHolidayExportDescription } from './holidayContent';
import { filterLocalHolidays, getSupplementalLocalResults, getLocalSearchScopeLabel } from './holidaySearch';

const snow = getChineseSolarTerms(2026).find(row => row.sourceKey === 'major-snow') as HolidayLike;

describe('H6 review regressions', () => {
  it('keeps a Korean solar-term alias absent from a successful wider search', () => {
    const local = filterLocalHolidays([snow], '대설', 'ko');
    expect(local).toEqual([snow]);
    expect(getSupplementalLocalResults([], local)).toEqual([snow]);
    expect(getSupplementalLocalResults(null, local)).toEqual([]);
    expect(getLocalSearchScopeLabel('ko')).toBe('선택한 국가');
  });

  it('deduplicates canonical occurrences, not names or dates shared across countries', () => {
    const sameOccurrence = { ...snow, description: undefined };
    const otherCountry = { ...snow, countryCode: 'JP' };
    const otherDate = { ...snow, id: undefined, date: '2026-12-08' };
    expect(getSupplementalLocalResults([sameOccurrence], [snow, otherCountry, otherCountry, otherDate]))
      .toEqual([otherCountry, otherDate]);
    const legacy = { ...snow, id: undefined };
    expect(getSupplementalLocalResults([legacy], [legacy, otherDate])).toEqual([otherDate]);
  });

  it('retains real solar-term cultural fields in English and explicitly discloses source prose in Chinese', () => {
    const before = JSON.stringify(snow);
    const en = getHolidayContent(snow, 'en');
    expect(snow.culturalInfo?.significance).toBeTruthy();
    expect(snow.culturalInfo?.traditions).toBeTruthy();
    expect(en.culturalInfo?.significance).toBe(snow.culturalInfo?.significance);
    expect(en.culturalInfo?.traditions).toBe(snow.culturalInfo?.traditions);
    const zh = getHolidayContent(snow, 'zh-CN');
    expect(zh.description).toContain('黄经255°');
    expect(zh.culturalInfo?.origin).toContain('古代中国');
    expect(zh.culturalInfo?.significance).toBeUndefined();
    expect(zh.culturalInfo?.traditions).toBeUndefined();
    expect(zh.originalCulturalInfo).toEqual(snow.culturalInfo);
    const exported = getHolidayExportDescription(snow, 'zh-CN');
    expect(exported).toContain(zh.originalLabel);
    expect(exported).toContain(snow.culturalInfo!.significance!);
    expect(exported).toContain(snow.culturalInfo!.traditions!);
    expect(JSON.stringify(snow)).toBe(before);
  });
});
