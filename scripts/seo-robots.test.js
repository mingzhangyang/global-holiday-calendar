import assert from 'node:assert/strict';
import { test } from 'vitest';
import { hasNoindex, hasNoindexHeader, hasNoindexMeta } from './seo-robots.mjs';

const metaCases = [
  ['generic none', '<meta name="robots" content="none">', true],
  ['second generic tag', '<meta name="robots" content="index"><meta name="robots" content="noindex">', true],
  ['Googlebot override', '<meta name="robots" content="index"><meta name="googlebot" content="noindex">', true],
  ['mixed case and unquoted', '<META CONTENT=NoNe NAME=GOOGLEBOT>', true],
  ['encoded directive', '<meta name=robots content="&#110;oindex">', true],
  ['quoted greater-than', '<meta data-note=">" name=robots content="noindex">', true],
  ['other crawler', '<meta name=bingbot content=none>', false],
  ['indexable directives', '<meta name=robots content="index, follow, max-snippet:-1">', false],
  ['nonblocking token', '<meta name=robots content="noindex-example, nonetheless">', false],
  ['comment and raw text', '<!-- <meta name=robots content=none> --><script>"<meta name=robots content=none>"</script><title><meta name=robots content=none></title>', false],
  ['quoted fake markup', '<div title="<meta name=robots content=none>"></div>', false],
];
for (const [name, html, expected] of metaCases) {
  test(`robots meta: ${name}`, () => assert.equal(hasNoindexMeta(html), expected));
}

const headerCases = [
  ['generic none', 'none', true],
  ['mixed case Googlebot', 'GoogleBot: NoIndex, follow', true],
  ['scoped none', 'bingbot: index, googlebot: none', true],
  ['generic blocking alongside scope', 'bingbot: index, noindex', true],
  ['generic before scope', 'none, bingbot: index', true],
  ['other crawler only', 'bingbot: noindex, googlebot: follow', false],
  ['other crawler none', 'bingbot: none', false],
  ['parameter and index', 'max-snippet:-1, index, follow', false],
  ['token boundary', 'noindex-example, nonetheless', false],
  ['missing header', null, false],
];
for (const [name, header, expected] of headerCases) {
  test(`robots header: ${name}`, () => assert.equal(hasNoindexHeader(header), expected));
}

test('conflicting sources cannot override a blocking rule', () => {
  assert.equal(hasNoindex('<meta name=robots content=index>', 'none'), true);
  assert.equal(hasNoindex('<meta name=googlebot content=none>', 'index'), true);
  assert.equal(hasNoindex('<meta name=robots content=index>', 'follow'), false);
  const headers = new Headers();
  headers.append('X-Robots-Tag', 'bingbot: index');
  headers.append('X-Robots-Tag', 'noindex');
  assert.equal(hasNoindex('', headers.get('X-Robots-Tag')), true);
});
