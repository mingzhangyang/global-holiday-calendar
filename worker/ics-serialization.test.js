import { test } from 'vitest';
import assert from 'node:assert/strict';
import { buildCalendar } from './ics.js';

test('subscription calendar terminates its last content line and folds UTF-8 by octets', () => {
  const value = buildCalendar([{ date: '2027-12-31', name: 'Holiday', localName: '祝'.repeat(40), countryCode: 'JP' }], 'Japan holidays');
  assert(value.endsWith('END:VCALENDAR\r\n'));
  assert(!value.endsWith('\r\n\r\n'));
  assert(!/[\r\n]/.test(value.replace(/\r\n/g, '')));
  assert(value.includes('DTEND;VALUE=DATE:20280101\r\n'));
  for (const line of value.split('\r\n')) assert(new TextEncoder().encode(line).length <= 75);
});
