'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const iml = require('../iml/dockvanta');
const { validateMakeSpec, validateImlString } = require('./validate-spec');

test('Make.com custom app JSON and IML specification passes validation', () => {
  validateMakeSpec();
});

test('IML validator rejects unbalanced expressions and unknown functions', () => {
  assert.throws(() => validateImlString('{{normalizeBaseUrl(connection.baseUrl)}}}}', 'test'), /Unmatched/);
  assert.throws(() => validateImlString('{{unknownHelper(body)}}', 'test'), /Unknown IML function/);
});

test('IML helper normalizeBaseUrl and joinSkus behave consistently', () => {
  assert.equal(iml.normalizeBaseUrl(), 'https://api.dockvanta.com');
  assert.equal(iml.normalizeBaseUrl('https://staging.dockvanta.com///'), 'https://staging.dockvanta.com');
  assert.equal(iml.joinSkus(' SKU-A, SKU-B ,SKU-A '), 'SKU-A,SKU-B');
  assert.equal(iml.joinSkus(['SKU-1', ' SKU-2 ', 'SKU-1']), 'SKU-1,SKU-2');
});

test('IML helper parseRetryAfterSeconds handles numeric seconds, HTTP-date, and fallback', () => {
  assert.equal(iml.parseRetryAfterSeconds('12', 5), 12);
  assert.equal(iml.parseRetryAfterSeconds(undefined, 7), 7);
  const futureDate = new Date(1765200010000).toUTCString();
  assert.equal(iml.parseRetryAfterSeconds(futureDate, 5, 1765200000000), 10);
});

test('IML verifyWebhookSignature checks v1 HMAC-SHA256 and 300s replay window', () => {
  const secret = 'whsec_make_secret_123';
  const body = '{"id":"evt-1","type":"order.received","data":{"orderNumber":"SO-55"}}';
  const now = 1765200000;
  const sig = iml.computeWebhookSignature(secret, now, body);

  assert.deepEqual(
    iml.verifyWebhookSignature(
      { 'X-Dockvanta-Timestamp': String(now), 'X-Dockvanta-Signature': sig },
      body,
      secret,
      300,
      now + 60,
    ),
    { valid: true, timestamp: now },
  );

  assert.deepEqual(
    iml.verifyWebhookSignature(
      { 'X-Dockvanta-Timestamp': String(now), 'X-Dockvanta-Signature': sig },
      `${body} `,
      secret,
      300,
      now,
    ),
    { valid: false, reason: 'signature_mismatch' },
  );

  assert.deepEqual(
    iml.verifyWebhookSignature(
      { 'X-Dockvanta-Timestamp': String(now), 'X-Dockvanta-Signature': sig },
      body,
      secret,
      300,
      now + 301,
    ),
    { valid: false, reason: 'timestamp_out_of_window' },
  );
});

test('IML unwrapWebhookEnvelope flattens WebhookEnvelope and preserves flat partner events', () => {
  const wrapped = iml.unwrapWebhookEnvelope({
    id: 'evt-1',
    type: 'shipment.created',
    createdAt: '2026-12-08T14:00:00Z',
    tenantId: 'tenant-1',
    data: { preparationNumber: 'SHP-001', saleOrderId: 'so-1' },
  });
  assert.equal(wrapped.id, 'evt-1');
  assert.equal(wrapped.eventType, 'shipment.created');
  assert.equal(wrapped.preparationNumber, 'SHP-001');

  const flat = iml.unwrapWebhookEnvelope({
    event_id: 'evt-flat-1',
    event_type: 'short_pick.call_requested',
    order_ref: 'SO-99',
  });
  assert.equal(flat.eventType, 'short_pick.call_requested');
  assert.equal(flat.order_ref, 'SO-99');
});
