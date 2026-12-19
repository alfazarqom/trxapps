import test from 'node:test';
import assert from 'node:assert/strict';
import { getPublicCorsHeaders } from './public-cors.mjs';

test('public product catalogue permits browser origins without credentialed CORS', () => {
  const headers = getPublicCorsHeaders('GET, OPTIONS');
  assert.equal(headers['Access-Control-Allow-Origin'], '*');
  assert.equal(headers['Access-Control-Allow-Methods'], 'GET, OPTIONS');
  assert.match(headers['Access-Control-Allow-Headers'], /apikey/);
  assert.match(headers['Access-Control-Allow-Headers'], /content-type/);
  assert.equal(headers['Access-Control-Allow-Credentials'], undefined);
});

test('guest checkout preflight permits POST and session/idempotency headers', () => {
  const headers = getPublicCorsHeaders('POST, OPTIONS');
  assert.equal(headers['Access-Control-Allow-Origin'], '*');
  assert.equal(headers['Access-Control-Allow-Methods'], 'POST, OPTIONS');
  assert.match(headers['Access-Control-Allow-Headers'], /x-session-token/);
  assert.match(headers['Access-Control-Allow-Headers'], /idempotency-key/);
});
