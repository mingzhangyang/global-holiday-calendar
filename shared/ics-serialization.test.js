import { test } from 'vitest';
import assert from 'node:assert/strict';
import { serializeIcsLines } from './ics-format.js';
import { generateIcsContent } from '../src/utils/calendarExport.ts';

function assertCrlf(value) {
  assert(value.endsWith('END:VCALENDAR\r\n'));
  assert(!value.endsWith('\r\n\r\n'));
  assert(!/[\r\n]/.test(value.replace(/\r\n/g, '')));
  for (const line of value.split('\r\n')) assert(new TextEncoder().encode(line).length <= 75);
}

test('iCalendar content lines are folded and terminated by CRLF, including the last line', () => {
  const lines = ['BEGIN:VCALENDAR', `SUMMARY:${'节🎆'.repeat(30)}`, 'END:VCALENDAR'];
  const value = serializeIcsLines(lines);
  assertCrlf(value);
  assert.equal(value.replace(/\r\n /g, ''), `${lines.join('\r\n')}\r\n`);
});

test('single-event client export uses the same CRLF-terminated serialization', () => {
  const value = generateIcsContent({ name: 'New Year', date: '2027-12-31', countryCode: 'US', country: 'United States' });
  assertCrlf(value);
  assert(value.includes('DTEND;VALUE=DATE:20280101\r\n'));
});
