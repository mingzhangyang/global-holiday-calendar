import { test } from 'vitest';
import assert from 'node:assert/strict';
import { buildSubscriptionUrl, checkSubscription, fetchRegionalYear, fetchRegionInventory, readRegionSelection, regionPathLabel, setRegionParams, validInventory } from './regionalCalendar';

const country = 'US', path = 'US/CA', year = 2027;
const inventory = ['US', 'US/CA', 'US/CA/LA', 'US/NY'];
const row = {
  id: 'ev1-' + 'a'.repeat(64), icsUid: 'test@global-holiday-calendar', name: 'Regional Day', date: '2027-01-02',
  countryCode: country, type: 'public', legalNature: 'statutory', scope: 'extended',
  jurisdiction: path, verification: 'rule-predicted', applicability: 'exact-engine-path', identity: { status: 'adopted' }
};
const quality = { status: 'complete', verification: 'rule-predicted' };
const data = { countryCode: country, year, scope: 'public', jurisdiction: path, jurisdictionInventory: inventory, holidays: [row], qualityByCountry: { US: quality } };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const withFetch = async (mock: typeof fetch, fn: () => Promise<void>) => {
  const previous = globalThis.fetch;
  globalThis.fetch = mock;
  try { await fn(); } finally { globalThis.fetch = previous; }
};

test('URL selection requires explicit single-country exact path and opt-in', () => {
  assert.deepEqual(readRegionSelection(new URLSearchParams(), ['US']), { path: null, invalid: false });
  assert.deepEqual(readRegionSelection(new URLSearchParams('jurisdiction=US/CA&regionMode=rule-predicted'), ['US']), { path, invalid: false });
  for (const query of ['jurisdiction=US/CA', 'regionMode=rule-predicted', 'jurisdiction=US&regionMode=rule-predicted', 'jurisdiction=GB/SCT&regionMode=rule-predicted', 'jurisdiction=US/CA&jurisdiction=US/NY&regionMode=rule-predicted', 'jurisdiction=US/CA&regionMode=rule-predicted&regionMode=rule-predicted']) {
    assert.equal(readRegionSelection(new URLSearchParams(query), ['US']).invalid, true, query);
  }
  assert.equal(readRegionSelection(new URLSearchParams('jurisdiction=US/CA&regionMode=rule-predicted'), ['US','GB']).invalid, true);
});

test('URL serialization clears stale selection and preserves unrelated parameters', () => {
  const params = new URLSearchParams('lang=zh-CN&jurisdiction=GB/SCT&regionMode=old');
  setRegionParams(params, 'US/CA/LA', 'US');
  assert.deepEqual(params.getAll('jurisdiction'), ['US/CA/LA']);
  assert.equal(params.get('regionMode'), 'rule-predicted');
  setRegionParams(params, null, 'US');
  assert.equal(params.toString(), 'lang=zh-CN');
  assert.throws(() => setRegionParams(params, 'GB/SCT', 'US'));
});

test('inventory checks exact parent paths and uses grounded display labels', () => {
  assert.ok(validInventory(inventory, country));
  assert.equal(validInventory(['US', 'US/CA/LA'], country), false);
  assert.equal(validInventory(['US', 'US', 'US/CA'], country), false);
  assert.equal(validInventory(['US', 'GB/SCT'], country), false);
  assert.equal(regionPathLabel('US/CA'), 'California (US/CA)');
  assert.equal(regionPathLabel('ZZ/A/B'), 'ZZ/A/B');
});

test('inventory is year-specific and rejects missing or cross-country metadata', async () => {
  await withFetch(async input => {
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('year'), '2027');
    assert.equal(url.searchParams.get('description'), 'false');
    assert.equal(url.searchParams.has('jurisdiction'), false);
    return json({ ...data, jurisdiction: null });
  }, async () => { assert.deepEqual(await fetchRegionInventory(country, year), inventory.slice(1)); });
  await withFetch(async () => json({ ...data, jurisdiction: null, year: 2026 }), async () => {
    await assert.rejects(fetchRegionInventory(country, year), /Invalid region inventory/);
  });
});

test('deduplicates concurrent identical requests without caching completed or blocked results', async () => {
  let calls = 0;
  await withFetch(async (input, init) => {
    calls++;
    const url = new URL(String(input));
    assert.equal(url.searchParams.get('jurisdiction'), path);
    assert.equal(url.searchParams.get('regionMode'), 'rule-predicted');
    assert.equal(init?.cache, 'no-store');
    return calls === 1 ? json(data) : json({}, 503);
  }, async () => {
    const result = await Promise.all([fetchRegionalYear(year, country, path, 'public'), fetchRegionalYear(year, country, path, 'public')]);
    assert.equal(calls, 1);
    assert.deepEqual(result[0].holidays, [row]);
    assert.deepEqual(result[0], result[1]);
    const blocked = await fetchRegionalYear(year, country, path, 'public');
    assert.equal(calls, 2);
    assert.equal(blocked.quality.status, 'unavailable');
    assert.deepEqual(blocked.holidays, []);
  });
});

test('regional requests never accept national, wrong-year, wrong-path, wrong-scope or incomplete data', async () => {
  for (const payload of [
    { ...data, jurisdiction: null }, { ...data, year: 2028 }, { ...data, jurisdiction: 'US/NY' }, { ...data, scope: 'all' },
    { ...data, qualityByCountry: { US: { status: 'partial', verification: 'rule-predicted' } } },
    { ...data, qualityByCountry: { US: { status: 'complete' } } },
    { ...data, holidays: [{ ...row, jurisdiction: 'US/NY' }] },
    { ...data, holidays: [{ ...row, legalNature: 'bank' }] },
    { ...data, holidays: [{ ...row, verification: undefined }] }, { ...data, holidays: [{ ...row, date: '2027-02-31' }] },
    { ...data, holidays: [row, { ...row, id: 'ev1-'+'b'.repeat(64) }] }
  ]) {
    await withFetch(async () => json(payload), async () => {
      const result = await fetchRegionalYear(year, country, path, 'public');
      assert.equal(result.quality.status, 'unavailable');
      assert.equal(result.holidays.length, 0);
    });
  }
});

test('region and scope are separate in-flight keys; public accepts regional statutory rows', async () => {
  const calls: string[] = [];
  await withFetch(async input => {
    const url = new URL(String(input)), scope = url.searchParams.get('scope'), region = url.searchParams.get('jurisdiction');
    calls.push(`${region}:${scope}`);
    return json({ ...data, scope, jurisdiction: region, holidays: [{ ...row, jurisdiction: region }] });
  }, async () => {
    const results = await Promise.all([fetchRegionalYear(year, country, path, 'public'), fetchRegionalYear(year, country, path, 'all'), fetchRegionalYear(year, country, 'US/NY', 'public')]);
    assert.equal(calls.length, 3);
    assert.ok(results.every(result => result.quality.status === 'complete'));
    assert.equal(results[0].holidays[0].scope, 'extended');
    assert.equal(results[2].holidays[0].jurisdiction, 'US/NY');
  });
});

test('out-of-range and inconsistent requests never hit the network', async () => {
  await withFetch(async () => { throw new Error('Unexpected request'); }, async () => {
    for (const [y, p] of [[2014, path], [2036, path], [year, 'GB/SCT']] as const) {
      assert.equal((await fetchRegionalYear(y, country, p, 'public')).quality.status, 'unavailable');
    }
    await assert.rejects(fetchRegionInventory(country, 2036));
  });
});

const complete = { ok: true, pendingYear: null, projectedYears: [] }, refused = { ok: false, pendingYear: null, projectedYears: [] };
test('subscription is rolling, exact, and refused on incomplete or non-ICS responses', async () => {
  const url = buildSubscriptionUrl(country, 'public', path, 'https://example.test');
  const params = new URL(url).searchParams;
  assert.equal(params.get('country'), country);
  assert.equal(params.get('jurisdiction'), path);
  assert.equal(params.get('regionMode'), 'rule-predicted');
  assert.equal(params.get('years'), '2');
  assert.equal(params.has('year'), false);
  assert.equal(new URL(buildSubscriptionUrl(country, 'all', null, 'https://example.test')).searchParams.has('jurisdiction'), false);
  const firstYear = new Date().getUTCFullYear();
  const header = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Holiday Calendar//EN', 'X-WR-CALNAME:US (US/CA\\, rule-predicted) holidays'];
  const event = (y: number) => ['BEGIN:VEVENT', 'UID:' + y + '@global-holiday-calendar', 'DTSTAMP:20260101T120000Z', 'DTSTART;VALUE=DATE:' + y + '0102', 'DTEND;VALUE=DATE:' + y + '0103', 'SUMMARY:Regional Day', 'STATUS:TENTATIVE', 'END:VEVENT'];
  const first = event(firstYear), second = event(firstYear + 1);
  const calendar = (lines: string[]) => [...lines, 'END:VCALENDAR', ''].join('\r\n');
  const good = calendar([...header, ...first, ...second]);
  const response = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/calendar; charset=utf-8' } });
  for (const body of [good, good.replace('US/CA\\, rule-', 'US/CA\\, rule-\r\n ')]) {
    await withFetch(async () => response(body), async () => { assert.deepEqual(await checkSubscription(url), complete); });
  }
  for (const body of [
    calendar(header), calendar([...header, ...first]), calendar([...header, ...first, ...second.slice(0, -1)]),
    good.replace('US/CA\\,', 'US/CA/LA\\,'), good.replace('rule-predicted', 'official'),
    good.replace('US (US/CA\\, rule-predicted) holidays', 'US holidays'),
    good.replace('STATUS:TENTATIVE', 'STATUS:CONFIRMED'), good.replace('SUMMARY:Regional Day\r\n', ''),
    good.replace('DTSTAMP:20260101T120000Z\r\n', ''), good.replace('UID:' + firstYear + '@global-holiday-calendar\r\n', ''),
    good.replace('DTSTART;VALUE=DATE:' + firstYear + '0102', 'DTSTART;VALUE=DATE:' + firstYear + '0231'),
    good.replace('DTEND;VALUE=DATE:' + firstYear + '0103', 'DTEND;VALUE=DATE:' + firstYear + '0102'),
    calendar([...header, ...first, ...event(firstYear + 2)]), calendar([...header, ...first, ...second, ...first]),
    good.replace('STATUS:TENTATIVE', 'STATUS:TENTATIVE\r\nSTATUS:CONFIRMED'),
    good.replace('BEGIN:VEVENT', 'BEGIN:VEVENT\r\nBEGIN:VEVENT'),
    'BEGIN:VCALENDAR\r\n'
  ]) {
    await withFetch(async () => response(body), async () => { assert.deepEqual(await checkSubscription(url), refused, body); });
  }
  await withFetch(async () => new Response('Incomplete', { status: 503 }), async () => { assert.deepEqual(await checkSubscription(url), refused); });
});

test('official exact-region claims require matching scope metadata', async () => {
  const officialScope = { id: 'scope-test', path, basis: 'regional-bank', revision: 'test-revision' };
  const evidence = { scopeId: officialScope.id, path, basis: officialScope.basis, revision: officialScope.revision,
    status: 'official-confirmed', scopeNote: 'Reviewed bank calendar', officialId: 'official-test', officialRole: 'nominal',
    correctionId: null, sourceIds: ['source-test'], references: [{ id: 'source-test', authority: 'Test authority',
      document: 'Bank calendar', url: 'https://example.test/calendar' }] };
  const official = { ...row, legalNature: 'bank', verification: 'official-confirmed', applicability: 'official-scope',
    officialEvidence: evidence };
  const verified = { ...data, qualityByCountry: { US: { ...quality, officialScope } }, holidays: [official] };
  await withFetch(async () => json(verified), async () => {
    assert.equal((await fetchRegionalYear(year, country, path, 'public')).quality.status, 'complete');
  });
  const malformed = [
    { ...evidence, path: 'US/NY' }, { ...evidence, scopeNote: undefined },
    { ...evidence, references: undefined }, { ...evidence, references: [] },
    { ...evidence, references: [null] }, { ...evidence, references: [{ ...evidence.references[0], authority: {} }] },
    { ...evidence, references: [{ ...evidence.references[0], document: '' }] },
    { ...evidence, references: [{ ...evidence.references[0], id: 'other' }] },
    { ...evidence, references: [{ ...evidence.references[0], url: 'javascript:alert(1)' }] },
    { ...evidence, officialId: null }, { ...evidence, sourceIds: ['source-test', 'source-test'] },
    { ...evidence, revision: '' }, null
  ];
  for (const bad of [...malformed.map(officialEvidence => ({ ...official, officialEvidence })), row]) {
    await withFetch(async () => json({ ...verified, holidays: [bad] }), async () => {
      assert.equal((await fetchRegionalYear(year, country, path, 'public')).quality.status, 'unavailable');
    });
  }
  for (const badScope of [{ ...officialScope, path: 'US/NY' }, { ...officialScope, id: '' }, null]) {
    await withFetch(async () => json({ ...verified, qualityByCountry: { US: { ...quality, officialScope: badScope } } }), async () => {
      assert.equal((await fetchRegionalYear(year, country, path, 'public')).quality.status, 'unavailable');
    });
  }
  const excludedEvidence = { ...evidence, status: 'outside-reviewed-scope', officialId: null, officialRole: null,
    correctionId: 'excluded-test', reason: 'Outside the reviewed bank scope' };
  const outside = { ...row, officialEvidence: excludedEvidence };
  const extended = { ...verified, scope: 'all', holidays: [outside] };
  await withFetch(async () => json(extended), async () => {
    assert.equal((await fetchRegionalYear(year, country, path, 'all')).quality.status, 'complete');
  });
  for (const bad of [{ ...outside, officialEvidence: { ...excludedEvidence, references: undefined } },
    { ...outside, officialEvidence: { ...excludedEvidence, reason: undefined } }, { ...row, officialEvidence: evidence }]) {
    await withFetch(async () => json({ ...extended, holidays: [bad] }), async () => {
      assert.equal((await fetchRegionalYear(year, country, path, 'all')).quality.status, 'unavailable');
    });
  }
  await withFetch(async () => json({ ...verified, holidays: [outside] }), async () => {
    assert.equal((await fetchRegionalYear(year, country, path, 'public')).quality.status, 'unavailable');
  });
});

test('confirmed region subscription events carry exact official scope markers', async () => {
  const url = buildSubscriptionUrl(country, 'public', path, 'https://example.test');
  const first = new Date().getUTCFullYear();
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Global Holiday Calendar//EN','X-WR-CALNAME:US (US/CA\\, rule-predicted) holidays', ...[first,first+1].flatMap(y => ['BEGIN:VEVENT',`UID:${y}@global-holiday-calendar`,'DTSTAMP:20260101T120000Z',`DTSTART;VALUE=DATE:${y}0102`,`DTEND;VALUE=DATE:${y}0103`,'SUMMARY:Day','STATUS:CONFIRMED','X-HOLIDAY-VERIFICATION:official-confirmed',`X-HOLIDAY-SCOPE:${path}`,'X-HOLIDAY-BASIS:regional-statutory','END:VEVENT']),'END:VCALENDAR',''];
  const good = lines.join('\r\n');
  await withFetch(async () => new Response(good, { headers: { 'Content-Type': 'text/calendar' } }), async () => { assert.deepEqual(await checkSubscription(url), complete); });
  await withFetch(async () => new Response(good.replace('X-HOLIDAY-SCOPE:US/CA','X-HOLIDAY-SCOPE:US/NY'), { headers: { 'Content-Type': 'text/calendar' } }), async () => { assert.deepEqual(await checkSubscription(url), refused); });
});

test('H2.6A explicitly opts into nonempty, validated partial regional browsing without persistent cache', async () => {
  const partialQuality = { status: 'partial', verification: 'rule-predicted', regionReview: { path, issueCount: 2 } };
  const partial = { ...data, qualityByCountry: { US: partialQuality } };
  let calls = 0;
  await withFetch(async (input, init) => {
    calls++;
    assert.equal(new URL(String(input)).searchParams.get('regionCoverage'), 'available');
    assert.equal(init?.cache, 'no-store');
    return json(partial);
  }, async () => {
    assert.deepEqual(await fetchRegionalYear(year, country, path, 'public'), { holidays: [row], quality: partialQuality });
    assert.deepEqual(await fetchRegionalYear(year, country, path, 'public'), { holidays: [row], quality: partialQuality });
    assert.equal(calls, 2);
  });
  for (const payload of [
    { ...partial, holidays: [] },
    { ...partial, holidays: [{ ...row, jurisdiction: 'US/NY' }] },
    { ...partial, qualityByCountry: { US: { ...partialQuality, regionReview: { path: 'US/NY', issueCount: 2 } } } },
    { ...partial, qualityByCountry: { US: { ...partialQuality, regionReview: { path, issueCount: 0 } } } },
    { ...partial, qualityByCountry: { US: { ...partialQuality, status: 'complete' } } },
    { ...partial, qualityByCountry: { US: { ...partialQuality, officialScope: {} } } }
  ]) {
    await withFetch(async () => json(payload), async () => {
      const result = await fetchRegionalYear(year, country, path, 'public');
      assert.equal(result.quality.status, 'unavailable');
      assert.deepEqual(result.holidays, []);
    });
  }
});

test('H2.6A preserves a validated review hold but never treats a transport failure as review evidence', async () => {
  const review = { path, issueCount: 1 };
  const hold = { year, scope: 'public', jurisdiction: path, holidays: [row],
    qualityByCountry: { US: { status: 'unavailable', verification: 'rule-predicted', regionReview: review } } };
  await withFetch(async () => json(hold, 503), async () => {
    assert.deepEqual(await fetchRegionalYear(year, country, path, 'public'), {
      holidays: [], quality: { status: 'unavailable', verification: 'rule-predicted', regionReview: review }
    });
  });
  for (const [payload, status] of [[{ ...hold, year: 2026 }, 503], [hold, 502], [{ error: 'network' }, 503]] as const) {
    await withFetch(async () => json(payload, status), async () => {
      assert.equal((await fetchRegionalYear(year, country, path, 'public')).quality.regionReview, undefined);
    });
  }
  assert.equal(new URL(buildSubscriptionUrl(country, 'public', path)).searchParams.has('regionCoverage'), false);
});

test('state employee scope accepts only exact official sector records', async () => {
  const md = 'US/MD';
  const officialScope = { id: 'us-2027-md-state-employee', path: md, basis: 'regional-state-employee', revision: 'test-revision' };
  const evidence = { ...officialScope, scopeId: officialScope.id, status: 'official-rule-derived',
    scopeNote: 'Observed state employee leave only', officialId: 'official-test', officialRole: 'observed',
    correctionId: null, sourceIds: ['md'], references: [{ id: 'md', authority: 'Maryland', document: 'Employee calendar',
      url: 'https://example.test/md' }] };
  const observed = { ...row, jurisdiction: md, name: 'State employee holiday', legalNature: 'sector',
    verification: 'official-rule-derived', applicability: 'official-scope', officialEvidence: evidence };
  const payload = { ...data, jurisdiction: md, jurisdictionInventory: [...inventory,md],
    qualityByCountry: { US: { ...quality, officialScope } }, holidays: [observed] };
  await withFetch(async () => json(payload), async () => {
    assert.deepEqual((await fetchRegionalYear(year,country,md,'public')).holidays,[observed]);
  });
  for(const wrong of [{ ...observed, legalNature:'statutory' },{ ...observed, jurisdiction:'US/CA' },
    { ...observed, legalNature:'bank' },{ ...observed, officialEvidence:undefined },
    { ...observed, officialEvidence:{...evidence,basis:'regional-bank'} }]) {
    await withFetch(async () => json({...payload,holidays:[wrong]}), async () => {
      assert.equal((await fetchRegionalYear(year,country,md,'public')).quality.status,'unavailable');
    });
  }
});


test('explicit basis is serialized, isolated and cannot be attached to the wrong scope', () => {
  const selected = new URLSearchParams('jurisdiction=US/MD&regionMode=rule-predicted&calendarBasis=regional-state-employee');
  assert.deepEqual(readRegionSelection(selected, ['US']), { path: 'US/MD', invalid: false, basis: 'regional-state-employee' });
  for (const query of ['calendarBasis=regional-state-employee',
    selected + '&calendarBasis=regional-bank', selected + '&category=all',
    selected + '&scope=all', selected + '&category=public&category=public',
    selected.toString().replace('regional-state-employee', 'regional-legal-definition')]) {
    assert.equal(readRegionSelection(new URLSearchParams(query), ['US']).invalid, true, query);
  }
  setRegionParams(selected, 'US/CA', 'US');
  assert.equal(selected.has('calendarBasis'), false);
  setRegionParams(selected, 'US/MD', 'US', 'regional-state-employee');
  assert.equal(selected.get('calendarBasis'), 'regional-state-employee');
  setRegionParams(selected, null, 'US');
  assert.equal(selected.toString(), '');
  assert.throws(() => setRegionParams(selected, null, 'US', 'regional-state-employee'));
  assert.throws(() => buildSubscriptionUrl('US', 'all', 'US/MD', undefined, 'regional-state-employee'));
});

test('explicit basis requests cannot share an in-flight automatic request or accept fallback rows', async () => {
  const basis = 'regional-bank' as const;
  const officialScope = { id: 'reviewed-ca', path, basis, revision: 'test-revision' };
  const evidence = { ...officialScope, scopeId: officialScope.id, status: 'official-confirmed',
    scopeNote: 'Exact reviewed bank scope', officialId: 'official-test', officialRole: 'nominal',
    correctionId: null, sourceIds: ['test'], references: [{ id: 'test', authority: 'Authority',
      document: 'Reviewed calendar', url: 'https://example.test/calendar' }] };
  const official = { ...row, legalNature: 'bank', verification: 'official-confirmed',
    applicability: 'official-scope', officialEvidence: evidence };
  const explicit = { ...data, calendarBasis: basis, holidays: [official],
    qualityByCountry: { US: { ...quality, officialScope } } };
  const requests: string[] = [];
  await withFetch(async input => {
    const url = new URL(String(input));
    requests.push(url.searchParams.get('calendarBasis') || 'automatic');
    return json(url.searchParams.has('calendarBasis') ? explicit : data);
  }, async () => {
    const [automatic, selected, repeated] = await Promise.all([
      fetchRegionalYear(year, country, path, 'public'),
      fetchRegionalYear(year, country, path, 'public', true, basis),
      fetchRegionalYear(year, country, path, 'public', true, basis)
    ]);
    assert.deepEqual(automatic.holidays, [row]);
    assert.deepEqual(selected.holidays, [official]);
    assert.deepEqual(selected, repeated);
    assert.deepEqual(requests.sort(), ['automatic', 'regional-bank']);
  });
  for (const bad of [data, { ...explicit, calendarBasis: 'regional-statutory' },
    { ...explicit, holidays: [] }, { ...explicit, holidays: [row] },
    { ...explicit, qualityByCountry: { US: quality } },
    { ...explicit, qualityByCountry: { US: { ...quality, officialScope: { ...officialScope, basis: 'regional-statutory' } } } }]) {
    await withFetch(async () => json(bad), async () => {
      assert.equal((await fetchRegionalYear(year, country, path, 'public', true, basis)).quality.status, 'unavailable');
    });
  }
});

test('explicit subscriptions require the chosen basis on every event and in the calendar title', async () => {
  const basis = 'regional-state-employee' as const, md = 'US/MD';
  const url = buildSubscriptionUrl(country, 'public', md, 'https://example.test', basis);
  assert.equal(new URL(url).searchParams.get('calendarBasis'), basis);
  const first = new Date().getUTCFullYear();
  const event = (y: number) => ['BEGIN:VEVENT','UID:'+y+'@global-holiday-calendar',
    'DTSTAMP:20260101T120000Z','DTSTART;VALUE=DATE:'+y+'0102','DTEND;VALUE=DATE:'+y+'0103',
    'SUMMARY:Observed employee holiday','STATUS:CONFIRMED','X-HOLIDAY-VERIFICATION:official-confirmed',
    'X-HOLIDAY-SCOPE:US/MD','X-HOLIDAY-BASIS:'+basis,'END:VEVENT'];
  const good = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Global Holiday Calendar//EN',
    'X-WR-CALNAME:United States (US/MD\\, '+basis+') holidays',...event(first),...event(first+1),
    'END:VCALENDAR',''].join('\r\n');
  const response = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/calendar' } });
  await withFetch(async () => response(good), async () => { assert.deepEqual(await checkSubscription(url), complete); });
  for (const bad of [good.replace('STATUS:CONFIRMED','STATUS:TENTATIVE'),
    good.replace('X-HOLIDAY-BASIS:'+basis,'X-HOLIDAY-BASIS:regional-statutory'),
    good.replace('US/MD\\, '+basis+')','US/MD\\, rule-predicted)'),
    good.replace('X-HOLIDAY-SCOPE:US/MD','X-HOLIDAY-SCOPE:US/VA')]) {
    await withFetch(async () => response(bad), async () => { assert.deepEqual(await checkSubscription(url), refused); });
  }
});


test('a feed may end with the current year only when it says so and every event is official', async () => {
  const md = 'US/MD', employee = 'regional-state-employee' as const, first = new Date().getUTCFullYear();
  const official = ['STATUS:CONFIRMED', 'X-HOLIDAY-VERIFICATION:official-confirmed', 'X-HOLIDAY-SCOPE:US/MD', 'X-HOLIDAY-BASIS:' + employee];
  const event = (y: number, status = official) => ['BEGIN:VEVENT', 'UID:' + y + '@global-holiday-calendar', 'DTSTAMP:20260101T120000Z',
    'DTSTART;VALUE=DATE:' + y + '0102', 'DTEND;VALUE=DATE:' + y + '0103', 'SUMMARY:Day', ...status, 'END:VEVENT'];
  const feed = (label: string, through: (string | number)[], ...events: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Holiday Calendar//EN',
    'X-WR-CALNAME:United States (US/MD\\, ' + label + ') holidays', 'X-WR-CALDESC:Covers dates through ' + first + '.',
    ...through.map(y => 'X-HOLIDAY-COVERED-THROUGH:' + y), ...events.flat(), 'END:VCALENDAR', ''].join('\r\n');
  const response = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/calendar' } });
  for (const [basis, label] of [[employee, employee], [null, 'rule-predicted']] as const) {
    const url = buildSubscriptionUrl(country, 'public', md, 'https://example.test', basis);
    await withFetch(async () => response(feed(label, [first], event(first))), async () => {
      assert.deepEqual(await checkSubscription(url), { ok: true, pendingYear: first + 1, projectedYears: [] });
    });
    for (const bad of [feed(label, [], event(first)), feed(label, [first + 1], event(first)), feed(label, [first - 1], event(first)),
      feed(label, [first, first], event(first)), feed(label, [first]), feed(label, [first], event(first + 1)),
      feed(label, [first], event(first), event(first + 1)), feed(label, [first], event(first, ['STATUS:TENTATIVE']))]) {
      await withFetch(async () => response(bad), async () => { assert.deepEqual(await checkSubscription(url), refused, bad); });
    }
  }
});


test('a feed with calculated dates is accepted only when they are tentative, and names their years', async () => {
  const md = 'US/MD', employee = 'regional-state-employee' as const, first = new Date().getUTCFullYear();
  const event = (y: number, verification: string, status: string) => ['BEGIN:VEVENT', 'UID:' + y + '@global-holiday-calendar', 'DTSTAMP:20260101T120000Z',
    'DTSTART;VALUE=DATE:' + y + '0102', 'DTEND;VALUE=DATE:' + y + '0103', 'SUMMARY:Day', 'STATUS:' + status, 'X-HOLIDAY-VERIFICATION:' + verification,
    'X-HOLIDAY-SCOPE:US/MD', 'X-HOLIDAY-BASIS:' + employee, 'END:VEVENT'];
  const official = event(first, 'official-confirmed', 'CONFIRMED');
  const feed = (label: string, ...events: string[][]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Global Holiday Calendar//EN',
    'X-WR-CALNAME:United States (US/MD\\, ' + label + ') holidays', ...events.flat(), 'END:VCALENDAR', ''].join('\r\n');
  const response = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/calendar' } });
  for (const [basis, label] of [[employee, employee], [null, 'rule-predicted']] as const) {
    const url = buildSubscriptionUrl(country, 'public', md, 'https://example.test', basis);
    await withFetch(async () => response(feed(label, official, event(first + 1, 'rule-projected', 'TENTATIVE'))), async () => {
      assert.deepEqual(await checkSubscription(url), { ok: true, pendingYear: null, projectedYears: [first + 1] });
    });
    // A calculated date must not claim confirmation.
    await withFetch(async () => response(feed(label, official, event(first + 1, 'rule-projected', 'CONFIRMED'))), async () => {
      assert.deepEqual(await checkSubscription(url), refused);
    });
  }
  // Explicit calendars never mix official evidence with a tentative status.
  await withFetch(async () => response(feed(employee, official, event(first + 1, 'official-confirmed', 'TENTATIVE'))), async () => {
    assert.deepEqual(await checkSubscription(buildSubscriptionUrl(country, 'public', md, 'https://example.test', employee)), refused);
  });
});

test('calculated calendars are accepted only when scope and events agree on their status', async () => {
  const scope = { id: 'calculated', path, basis: 'regional-statutory', revision: 'test' };
  const holiday = (status: string) => ({ ...row, verification: status, applicability: 'official-scope', officialEvidence: { ...scope, scopeId: scope.id, status,
    scopeNote: 'Calculated', officialId: 'test', officialRole: 'nominal', correctionId: null, sourceIds: ['law'],
    references: [{ id: 'law', authority: 'State', document: 'Law', url: 'https://example.test/law' }] } });
  for (const [status, projected, expected] of [['rule-projected', true, 'complete'], ['official-confirmed', undefined, 'complete'],
    ['rule-projected', undefined, 'unavailable'], ['official-confirmed', true, 'unavailable'], ['rule-projected', false, 'unavailable']] as const) {
    const officialScope = { ...scope, ...(projected === undefined ? {} : { projected }) };
    await withFetch(async () => json({ ...data, holidays: [holiday(status)], qualityByCountry: { US: { ...quality, officialScope } } }), async () => {
      assert.equal((await fetchRegionalYear(year, country, path, 'public')).quality.status, expected, status + ' ' + projected);
    });
  }
});

test('verified alternative scopes are distinct, default-first and recoverable on a missing explicit basis',async()=>{
  const statutory={id:'legal',path,basis:'regional-statutory',revision:'test'};
  const employee={id:'employee',path,basis:'regional-state-employee',revision:'test'};
  const officialScopes=[statutory,employee];
  const official={...row,verification:'official-confirmed',applicability:'official-scope',
    officialEvidence:{...statutory,scopeId:statutory.id,status:'official-confirmed',scopeNote:'Reviewed legal holidays',
      officialId:'test',officialRole:'nominal',correctionId:null,sourceIds:['test'],
      references:[{id:'test',authority:'State',document:'Law',url:'https://example.test/law'}]}};
  const payload={...data,holidays:[official],qualityByCountry:{US:{...quality,officialScope:statutory,officialScopes}}};
  await withFetch(async()=>json(payload),async()=>{
    assert.deepEqual((await fetchRegionalYear(year,country,path,'public')).quality.officialScopes,officialScopes);
  });
  for(const choices of [[employee,statutory],[statutory,statutory],[statutory,{...employee,path:'US/NY'}],
      [statutory,{...employee,revision:'other'}],[employee]]){
    await withFetch(async()=>json({...payload,qualityByCountry:{US:{...quality,officialScope:statutory,officialScopes:choices}}}),async()=>{
      assert.equal((await fetchRegionalYear(year,country,path,'public')).quality.status,'unavailable');
    });
  }
  const blocked={year,scope:'public',jurisdiction:path,calendarBasis:'regional-bank',
    qualityByCountry:{US:{status:'unavailable',verification:'rule-predicted',officialScopes}}};
  await withFetch(async()=>json(blocked,503),async()=>{
    const result=await fetchRegionalYear(year,country,path,'public',true,'regional-bank');
    assert.deepEqual(result.holidays,[]);
    assert.deepEqual(result.quality.officialScopes,officialScopes);
  });
});
