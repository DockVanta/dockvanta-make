'use strict';

const { createHmac, timingSafeEqual } = require('node:crypto');

const DEFAULT_BASE_URL = 'https://api.dockvanta.com';
const DEFAULT_TOLERANCE_SECONDS = 300;

/**
 * Normalizes a custom DockVanta base URL, stripping trailing slashes and defaulting to Cloud.
 */
function normalizeBaseUrl(baseUrl) {
  const raw = typeof baseUrl === 'string' && baseUrl.trim() ? baseUrl.trim() : DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, '');
}

/**
 * Joins an array or comma-separated SKU list into a deduplicated comma-separated string.
 */
function joinSkus(skus) {
  const raw = Array.isArray(skus) ? skus : String(skus || '').split(',');
  const seen = new Set();
  const out = [];
  for (const entry of raw) {
    const sku = String(entry || '').trim();
    if (sku && !seen.has(sku)) {
      seen.add(sku);
      out.push(sku);
    }
  }
  return out.join(',');
}

/**
 * Parses an HTTP Retry-After header (seconds or HTTP-date) into integer seconds for Make rate limits.
 */
function parseRetryAfterSeconds(headerValue, fallbackSeconds = 5, nowMs = Date.now()) {
  if (headerValue === undefined || headerValue === null) {
    return fallbackSeconds;
  }
  const trimmed = String(headerValue).trim();
  if (!trimmed) {
    return fallbackSeconds;
  }
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? Math.ceil(secs) : fallbackSeconds;
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, Math.ceil((parsedDate - nowMs) / 1000));
  }
  return fallbackSeconds;
}

function lookupHeader(headers, name) {
  if (!headers || typeof headers !== 'object') {
    return undefined;
  }
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

/**
 * Computes `v1=<lowercase hex HMAC-SHA256(secret, "{timestamp}.{rawUtf8Body}")>`.
 */
function computeWebhookSignature(signingSecret, timestamp, rawBody) {
  const secret = String(signingSecret || '').trim();
  if (!secret) {
    throw new Error('signingSecret is required.');
  }
  const ts = String(timestamp ?? '').trim();
  if (!ts) {
    throw new Error('timestamp is required.');
  }
  const utf8 = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody || '').toString('utf8');
  const hex = createHmac('sha256', Buffer.from(secret, 'utf8'))
    .update(`${ts}.${utf8}`, 'utf8')
    .digest('hex');
  return `v1=${hex}`;
}

/**
 * Verifies X-Dockvanta-Timestamp + X-Dockvanta-Signature within a 300s replay tolerance.
 */
function verifyWebhookSignature(
  headers,
  rawBody,
  signingSecret,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  nowSeconds,
) {
  const secret = String(signingSecret || '').trim();
  if (!secret) {
    return { valid: false, reason: 'missing_secret' };
  }

  const rawTs = String(lookupHeader(headers, 'x-dockvanta-timestamp') || '').trim();
  if (!rawTs) {
    return { valid: false, reason: 'missing_timestamp' };
  }

  const rawSig = String(lookupHeader(headers, 'x-dockvanta-signature') || '').trim();
  if (!rawSig) {
    return { valid: false, reason: 'missing_signature' };
  }

  if (!/^-?\d+$/.test(rawTs)) {
    return { valid: false, reason: 'invalid_timestamp' };
  }

  const tsNum = Number(rawTs);
  if (!Number.isSafeInteger(tsNum)) {
    return { valid: false, reason: 'invalid_timestamp' };
  }

  const currentSec = nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(currentSec - tsNum) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_out_of_window' };
  }

  if (!rawSig.startsWith('v1=')) {
    return { valid: false, reason: 'invalid_scheme' };
  }

  const expected = computeWebhookSignature(secret, rawTs, rawBody);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(rawSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: 'signature_mismatch' };
  }

  return { valid: true, timestamp: tsNum };
}

/**
 * Unwraps a signed DockVanta WebhookEnvelope into a flat record for Make.com scenario mapping.
 */
function unwrapWebhookEnvelope(body) {
  if (!body || typeof body !== 'object') {
    return body;
  }
  if (body.data && typeof body.data === 'object' && body.type) {
    return {
      ...body.data,
      id: body.id,
      eventType: body.type,
      createdAt: body.createdAt,
      tenantId: body.tenantId,
    };
  }
  return {
    ...body,
    eventType: body.event_type || body.type,
  };
}

module.exports = {
  DEFAULT_BASE_URL,
  DEFAULT_TOLERANCE_SECONDS,
  normalizeBaseUrl,
  joinSkus,
  parseRetryAfterSeconds,
  lookupHeader,
  computeWebhookSignature,
  verifyWebhookSignature,
  unwrapWebhookEnvelope,
};
