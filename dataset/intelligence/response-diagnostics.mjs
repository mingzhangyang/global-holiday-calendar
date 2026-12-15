// Bounded diagnostic codes only. This module does not grant access.
const allowed = new Set([
  'response-media-missing', 'response-media-html', 'response-media-other',
  'response-content-encoding', 'response-declared-size', 'response-stream-size',
  'response-incomplete', 'response-stream-error'
]);

export function responseHeaderFailure(headers, mediaType, maxBytes) {
  const media = String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (media !== mediaType) {
    if (!media) return 'response-media-missing';
    if (media === 'text/html' || media === 'application/xhtml+xml') return 'response-media-html';
    return 'response-media-other';
  }
  if (headers['content-encoding'] && headers['content-encoding'] !== 'identity') return 'response-content-encoding';
  if (Number(headers['content-length']) > maxBytes) return 'response-declared-size';
  return null;
}

export function boundedResponseFailure(value) {
  return typeof value === 'string' && allowed.has(value) ? value : null;
}

export function readResponseBody(res, maxBytes, failure, resolve, reject) {
  const incomplete = () => reject(failure('incomplete response', 'response-incomplete'));
  const chunks = [];
  let size = 0;
  res.on('aborted', incomplete);
  res.on('data', chunk => {
    size += chunk.length;
    if (size > maxBytes) {
      // destroy() can synchronously emit 'aborted'.
      reject(failure('response byte limit', 'response-stream-size'));
      res.destroy();
      return;
    }
    chunks.push(chunk);
  });
  res.on('end', () => res.complete ? resolve(Buffer.concat(chunks)) : incomplete());
}
