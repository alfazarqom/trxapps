const ALLOWED_HEADERS = [
  'authorization',
  'x-client-info',
  'apikey',
  'content-type',
  'x-session-token',
  'x-order-token',
  'x-chat-token',
  'idempotency-key',
].join(', ');

/** CORS for public browser-facing APIs that enforce authorization in the handler. */
export function getPublicCorsHeaders(methods) {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': ALLOWED_HEADERS,
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Max-Age': '86400',
  };
}
