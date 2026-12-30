// H2.7F: offset-preserving JSON edits. The official registries are hand
// formatted; a candidate must change only the bytes of the values it changes
// so a reviewer reads a small diff. Every patch is verified by parsing the
// result and comparing it with the intended object, so formatting can never
// hide a structural change.
const fail = message => { throw new Error(message); };
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
export const sameJson = (a, b) => canonical(a) === canonical(b);

/** Parse JSON text into a node tree with the character span of every value. */
export function parseSpans(text) {
  let i = 0;
  const ws = () => { while (i < text.length && ' \t\r\n'.includes(text[i])) i++; };
  const str = () => {
    const start = i; i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (text[i] !== '"') fail('unterminated JSON string');
    i++;
    return JSON.parse(text.slice(start, i));
  };
  const value = () => {
    ws();
    const start = i, c = text[i];
    if (c === '{') {
      i++; const members = []; ws();
      if (text[i] === '}') { i++; return { kind: 'object', start, end: i, members }; }
      for (;;) {
        ws(); if (text[i] !== '"') fail(`expected key at ${i}`);
        const key = str(); ws(); if (text[i++] !== ':') fail(`expected : at ${i}`);
        members.push({ key, node: value() }); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i++] !== '}') fail(`expected } at ${i}`);
        return { kind: 'object', start, end: i, members };
      }
    }
    if (c === '[') {
      i++; const items = []; ws();
      if (text[i] === ']') { i++; return { kind: 'array', start, end: i, items }; }
      for (;;) {
        items.push(value()); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i++] !== ']') fail(`expected ] at ${i}`);
        return { kind: 'array', start, end: i, items };
      }
    }
    if (c === '"') { str(); return { kind: 'scalar', start, end: i }; }
    const m = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 64));
    if (!m) fail(`unexpected JSON token at ${i}`);
    i += m[0].length;
    return { kind: 'scalar', start, end: i };
  };
  const root = value(); ws();
  if (i !== text.length) fail('trailing JSON text');
  return root;
}

function nodeAt(root, path) {
  let node = root;
  for (const step of path) {
    if (typeof step === 'number') { node = node.kind === 'array' ? node.items[step] : undefined; }
    else { node = node.kind === 'object' ? node.members.find(m => m.key === step)?.node : undefined; }
    if (!node) fail(`JSON path not found: ${path.join('/')}`);
  }
  return node;
}
const lineIndent = (text, pos) => {
  const lineStart = text.lastIndexOf('\n', pos - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))[0];
};
const startsLine = (text, pos) => /^[ \t]*$/.test(text.slice(text.lastIndexOf('\n', pos - 1) + 1, pos));
/** Single-line serialization in the registries' `{"k": v, "k2": v}` style. */
export function inline(value) {
  if (Array.isArray(value)) return '[' + value.map(inline).join(', ') + ']';
  if (value && typeof value === 'object') return '{' + Object.entries(value).map(([k, v]) => JSON.stringify(k) + ': ' + inline(v)).join(', ') + '}';
  return JSON.stringify(value);
}
const pretty = (value, indent) => JSON.stringify(value, null, 2).split('\n').join('\n' + indent);
// A new value follows the shape of its neighbour: one line if it is one line.
const like = (text, sibling, value, indent) => {
  const t = text.slice(sibling.start, sibling.end);
  return t.includes('\n') ? pretty(value, indent) : /[{[]/.test(t[0]) && !/": |, /.test(t) ? JSON.stringify(value) : inline(value);
};

/**
 * Apply edits and return the new text. Edits:
 *   { op: 'replace', path, value }
 *   { op: 'insert-item', path, index, values }  (index === length appends; all values at one index go in one edit)
 *   { op: 'add-member', path, key, value }      (appended to a non-empty object)
 * `expected` is the object the result must parse to.
 */
export function patchJsonText(text, edits, expected) {
  const root = parseSpans(text), splices = [], targets = new Set();
  for (const e of edits) {
    const target = JSON.stringify([e.op, e.path, e.index ?? null, e.key ?? null]);
    if (targets.has(target)) fail('duplicate JSON edit target'); targets.add(target);
    const node = nodeAt(root, e.path);
    if (e.op === 'replace') {
      const indent = lineIndent(text, node.start);
      // Same shape as the value it replaces; a one-element array has no separator to copy, so look at its line.
      const own = text.slice(node.start, node.end), line = text.slice(text.lastIndexOf('\n', node.start) + 1, text.indexOf('\n', node.end) >>> 0);
      splices.push([node.start, node.end, own.includes('\n') ? pretty(e.value, indent) : /": |, /.test(own) || (!/[,:]/.test(own) && /": |, /.test(line)) ? inline(e.value) : JSON.stringify(e.value)]);
    } else if (e.op === 'insert-item') {
      if (node.kind !== 'array' || !node.items.length) fail('insert-item needs a non-empty array');
      if (!Number.isInteger(e.index) || e.index < 0 || e.index > node.items.length) fail('insert-item index out of range');
      const ref = node.items[Math.min(e.index, node.items.length - 1)];
      const ownLine = startsLine(text, ref.start), indent = lineIndent(text, ref.start);
      const sep = ownLine ? ',\n' + indent : ', ';
      if (!Array.isArray(e.values) || !e.values.length) fail('insert-item needs values');
      const body = e.values.map(v => like(text, ref, v, indent)).join(sep);
      if (e.index === node.items.length) splices.push([ref.end, ref.end, sep + body]);
      else splices.push([ref.start, ref.start, body + sep]);
    } else if (e.op === 'add-member') {
      if (node.kind !== 'object' || !node.members.length) fail('add-member needs a non-empty object');
      if (node.members.some(m => m.key === e.key)) fail(`member already exists: ${e.key}`);
      const last = node.members.at(-1).node;
      const keyStart = text.lastIndexOf('"', text.lastIndexOf(':', last.start));
      const keyOpen = text.lastIndexOf('"', keyStart - 1);
      const ownLine = startsLine(text, keyOpen), indent = lineIndent(text, keyOpen);
      const compact = !text.slice(keyStart, last.start).includes(' ');
      const member = JSON.stringify(e.key) + (compact ? ':' : ': ') + like(text, last, e.value, indent);
      splices.push([last.end, last.end, (ownLine ? ',\n' + indent : compact ? ',' : ', ') + member]);
    } else fail(`unknown JSON edit ${e.op}`);
  }
  splices.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  for (let k = 1; k < splices.length; k++) if (splices[k][1] > splices[k - 1][0]) fail('overlapping JSON edits');
  let out = text;
  for (const [s, e, t] of splices) out = out.slice(0, s) + t + out.slice(e);
  if (expected !== undefined && !sameJson(JSON.parse(out), expected)) fail('JSON patch does not produce the intended object');
  return out;
}

/** Replace an array that has one item per line. Unchanged items keep their exact text, so a diff shows only real changes. */
export function replaceItems(text, path, next) {
  const node = nodeAt(parseSpans(text), path);
  if (node.kind !== 'array' || !node.items.length || !startsLine(text, node.items[0].start) || !next.length) fail('replaceItems needs a non-empty array with one item per line');
  const kept = new Map(node.items.map(item => { const own = text.slice(item.start, item.end); return [canonical(JSON.parse(own)), own]; }));
  const indent = lineIndent(text, node.items[0].start);
  const body = next.map(value => kept.get(canonical(value)) ?? like(text, node.items[0], value, indent)).join(',\n' + indent);
  return text.slice(0, node.items[0].start) + body + text.slice(node.items.at(-1).end);
}
