import { PassThrough } from 'node:stream';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readResponseBody, responseHeaderFailure, boundedResponseFailure } from './response-diagnostics.mjs';

const check = headers => responseHeaderFailure(headers, 'text/plain', 2_000_000);

test('original header admission is unchanged, including exact normalized MIME and identity encoding', () => {
  assert.equal(check({'content-type':'Text/Plain; charset=UTF-8', 'content-encoding':'identity', 'content-length':'2000000'}),null);
  assert.equal(check({'content-type':'text/plain'}),null);
  for (const media of ['text/plain','text/html','application/octet-stream','', 'TEXT/PLAIN; charset=UTF-8']) {
    for (const encoding of ['', 'identity','gzip','br','IDENTITY']) {
      for (const length of [0,2000000,2000001,undefined]) {
        const headers = {'content-type':media,'content-encoding':encoding,'content-length':length};
        const normalized = String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        const formerlyRejected = Boolean(normalized !== 'text/plain' || (headers['content-encoding'] && headers['content-encoding'] !== 'identity') || Number(headers['content-length']) > 2_000_000);
        assert.equal(Boolean(check(headers)),formerlyRejected);
      }
    }
  }
});

test('separates bounded HTTP 200 rejection causes', () => {
  assert.equal(check({}),'response-media-missing');
  assert.equal(check({'content-type':'text/html'}),'response-media-html');
  assert.equal(check({'content-type':'application/xhtml+xml'}),'response-media-html');
  assert.equal(check({'content-type':'application/octet-stream'}),'response-media-other');
  assert.equal(check({'content-type':'text/plain','content-encoding':'gzip'}),'response-content-encoding');
  assert.equal(check({'content-type':'text/plain','content-length':'2000001'}),'response-declared-size');
});

test('only enumerated diagnostic values are retained, never remote strings', () => {
  for (const code of ['response-media-missing','response-media-html','response-media-other','response-content-encoding','response-declared-size','response-stream-size','response-incomplete','response-stream-error']) assert.equal(boundedResponseFailure(code),code);
  for (const value of [null,undefined,{},1,'private response text','response-media-html\nsecret']) assert.equal(boundedResponseFailure(value),null);
});

function readFourBytes(stream) {
  const failure = (message, responseFailure) => Object.assign(new Error(message), { responseFailure });
  return new Promise((resolve, reject) => readResponseBody(stream, 4, failure, resolve, reject));
}

test('chunked response preserves the size failure across synchronous abort on destroy', async () => {
  const stream = new PassThrough({
    destroy(error, done) {
      this.emit('aborted');
      done(error);
    }
  });
  const body = readFourBytes(stream);
  stream.write('1234');
  assert.equal(stream.destroyed, false);
  stream.write('5');
  assert.equal(stream.destroyed, true);
  await assert.rejects(body, { responseFailure: 'response-stream-size' });
});

test('remote abort remains incomplete and exact-limit complete bodies succeed', async () => {
  const interrupted = new PassThrough();
  const body = readFourBytes(interrupted);
  interrupted.write('12');
  interrupted.emit('aborted');
  interrupted.destroy();
  await assert.rejects(body, { responseFailure: 'response-incomplete' });

  const complete = new PassThrough();
  const accepted = readFourBytes(complete);
  complete.complete = true;
  complete.end('1234');
  assert.deepEqual(await accepted, Buffer.from('1234'));
});
