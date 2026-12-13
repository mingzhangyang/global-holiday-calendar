// Google Search accepts generic robots and Googlebot-specific directives.
const blocksIndexing = value => /(?:^|[\s,])(?:noindex|none)(?=$|[\s,])/i.test(value);

export function hasNoindexHeader(value = '') {
  // Fetch combines repeated X-Robots-Tag fields with commas. A bare blocking
  // token may be a separate generic field, so reject it even after a scoped
  // directive; explicitly other-bot-only directives do not block Googlebot.
  return (value || '').split(',').some(part => {
    const scoped = /^\s*([\w-]+)\s*:\s*(.*)$/s.exec(part);
    return scoped ? scoped[1].toLowerCase() === 'googlebot' && blocksIndexing(scoped[2]) : blocksIndexing(part);
  });
}

// Query responses have a deliberately strict Worker contract. Do not use the
// conservative canonical-page detector as positive evidence: Fetch can merge
// scoped rules and separate generic fields into an indistinguishable string.
export function hasQueryRobotsPolicy(value) {
  return /^\s*(?:noindex\s*,\s*follow|follow\s*,\s*noindex)\s*$/i.test(value || '');
}

const decode = value => value.replace(/&#(x[\da-f]+|\d+);?/gi, (_, entity) => {
  const code = entity[0].toLowerCase() === 'x' ? parseInt(entity.slice(1), 16) : Number(entity);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
}).replace(/&(?:Tab|NewLine|comma);/g, entity => ({ '&Tab;': '\t', '&NewLine;': '\n', '&comma;': ',' })[entity]);

export function hasNoindexMeta(html) {
  // Inspect actual meta start tags, skipping comments and raw-text/RCDATA
  // elements. Quoted attribute values can contain >; unquoted values are valid.
  const tags = /<!--[\s\S]*?-->|<(script|style|title|textarea)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>|<([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  for (const tag of html.matchAll(tags)) {
    if (tag[2]?.toLowerCase() !== 'meta') continue;
    const attrs = Object.create(null);
    for (const match of tag[0].slice(5, -1).matchAll(/(?:^|\s)([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      const name = match[1].toLowerCase();
      if (!(name in attrs)) attrs[name] = decode(match[2] ?? match[3] ?? match[4] ?? '');
    }
    if (['robots', 'googlebot'].includes(attrs.name?.toLowerCase()) && blocksIndexing(attrs.content || '')) return true;
  }
  return false;
}

export function hasNoindex(html, header) {
  return hasNoindexHeader(header) || hasNoindexMeta(html);
}
