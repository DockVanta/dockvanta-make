'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const iml = require('../iml/dockvanta');

const ROOT = path.resolve(__dirname, '..');

function readJson(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return JSON.parse(raw);
}

function collectStrings(node, pathPrefix = '', out = []) {
  if (typeof node === 'string') {
    out.push({ path: pathPrefix, value: node });
  } else if (Array.isArray(node)) {
    node.forEach((item, idx) => collectStrings(item, `${pathPrefix}[${idx}]`, out));
  } else if (node && typeof node === 'object') {
    for (const [key, val] of Object.entries(node)) {
      collectStrings(val, pathPrefix ? `${pathPrefix}.${key}` : key, out);
    }
  }
  return out;
}

const KNOWN_IML_FUNCTIONS = new Set([
  'if',
  'ifempty',
  'length',
  ...Object.keys(iml).filter((k) => typeof iml[k] === 'function'),
]);

function validateImlString(str, location) {
  let idx = 0;
  while (idx < str.length) {
    const open = str.indexOf('{{', idx);
    if (open === -1) {
      assert.equal(str.indexOf('}}', idx), -1, `Unmatched closing }} in ${location}: ${str}`);
      break;
    }
    const close = str.indexOf('}}', open + 2);
    assert.notEqual(close, -1, `Unclosed {{ in ${location}: ${str}`);

    const expr = str.slice(open + 2, close).trim();
    assert.ok(expr.length > 0, `Empty IML expression in ${location}`);

    // Check balanced parentheses outside single-quoted literals
    let depth = 0;
    let inSingleQuote = false;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === "'" && expr[i - 1] !== '\\') {
        inSingleQuote = !inSingleQuote;
      } else if (!inSingleQuote) {
        if (ch === '(') depth += 1;
        if (ch === ')') depth -= 1;
        assert.ok(depth >= 0, `Unbalanced parentheses in ${location}: {{${expr}}}`);
      }
    }
    assert.equal(inSingleQuote, false, `Unclosed string literal in ${location}: {{${expr}}}`);
    assert.equal(depth, 0, `Unclosed parentheses in ${location}: {{${expr}}}`);

    // Validate function calls inside IML expression
    const fnMatches = expr.matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g);
    for (const m of fnMatches) {
      assert.ok(
        KNOWN_IML_FUNCTIONS.has(m[1]),
        `Unknown IML function "${m[1]}" in ${location}: {{${expr}}}`,
      );
    }

    idx = close + 2;
  }
}

function validateMakeSpec() {
  const metadata = readJson('metadata.json');
  assert.equal(metadata.name, 'dockvanta');
  assert.equal(metadata.label, 'DockVanta');
  assert.equal(metadata.publisher.email, 'support@dockvanta.com');
  assert.equal(metadata.publisher.website, 'https://dockvanta.com/');
  assert.equal(metadata.documentation, 'https://dockvanta.com/integrations/make/');
  assert.equal(metadata.apiBaseUrl, 'https://api.dockvanta.com');

  const base = readJson('base.json');
  assert.equal(base.headers['X-Dockvanta-Api-Key'], '{{connection.apiKey}}');
  assert.ok(base.response.limit.condition.includes('429'));
  assert.ok(base.response.limit.delay.includes('parseRetryAfterSeconds'));

  const connection = readJson('connection.json');
  assert.equal(connection.name, 'dockvanta-api-key');
  assert.ok(connection.communication.url.endsWith('/api/v1/me'));
  assert.equal(connection.communication.method, 'GET');
  assert.equal(connection.labelTemplate, '{{data.tenantName}}');

  const webhookFiles = fs
    .readdirSync(path.join(ROOT, 'webhooks'))
    .filter((f) => f.endsWith('.json'))
    .sort();
  assert.ok(webhookFiles.length >= 7);

  const seenEvents = new Set();
  for (const file of webhookFiles) {
    const rel = `webhooks/${file}`;
    const spec = readJson(rel);
    assert.equal(spec.type, 'web', `${rel} must be type "web"`);
    assert.equal(spec.attach.url, '/api/v1/webhooks', `${rel} attach url`);
    assert.equal(spec.attach.method, 'POST', `${rel} attach method`);
    assert.equal(spec.detach.url, '/api/v1/webhooks/{{webhook.id}}', `${rel} detach url`);
    assert.equal(spec.detach.method, 'DELETE', `${rel} detach method`);
    assert.ok(spec.communication.valid.includes('verifyWebhookSignature'), `${rel} must verify HMAC`);
    assert.ok(Array.isArray(spec.interface) && spec.interface.length > 0, `${rel} interface`);
    assert.ok(spec.samples && typeof spec.samples === 'object', `${rel} samples`);

    if (Array.isArray(spec.attach.body?.eventTypes)) {
      for (const evt of spec.attach.body.eventTypes) {
        seenEvents.add(evt);
      }
    }

    for (const s of collectStrings(spec, rel)) {
      validateImlString(s.value, s.path);
    }
  }

  for (const expectedEvent of [
    'order.received',
    'order.dispatched',
    'shipment.created',
    'inventory.adjusted',
    'short_pick.call_requested',
    'return.completed',
  ]) {
    assert.ok(seenEvents.has(expectedEvent), `Missing webhook for event ${expectedEvent}`);
  }

  const expectedModules = {
    'list-orders.json': { method: 'GET', url: '/api/v1/orders', type: 'search' },
    'create-order.json': { method: 'POST', url: '/api/v1/orders', type: 'action' },
    'check-availability.json': { method: 'GET', url: '/api/v1/availability', type: 'action' },
    'list-products.json': { method: 'GET', url: '/api/v1/products', type: 'search' },
    'create-shipment.json': { method: 'POST', url: '/api/v1/shipments', type: 'action' },
  };

  for (const [file, expectMeta] of Object.entries(expectedModules)) {
    const rel = `modules/${file}`;
    const mod = readJson(rel);
    assert.equal(mod.type, expectMeta.type, `${rel} type`);
    assert.equal(mod.connection, 'dockvanta-api-key', `${rel} connection`);
    assert.equal(mod.communication.method, expectMeta.method, `${rel} method`);
    assert.equal(mod.communication.url, expectMeta.url, `${rel} url`);
    assert.ok(Array.isArray(mod.expect) && mod.expect.length > 0, `${rel} expect`);
    assert.ok(Array.isArray(mod.interface) && mod.interface.length > 0, `${rel} interface`);
    assert.ok(mod.samples && typeof mod.samples === 'object', `${rel} samples`);

    for (const s of collectStrings(mod, rel)) {
      validateImlString(s.value, s.path);
    }
  }

  for (const rootFile of ['metadata.json', 'base.json', 'connection.json']) {
    const obj = readJson(rootFile);
    for (const s of collectStrings(obj, rootFile)) {
      validateImlString(s.value, s.path);
    }
  }

  if (require.main === module) {
    console.log(
      `Make.com app spec validated: ${webhookFiles.length} webhooks, ${Object.keys(expectedModules).length} modules, 0 errors.`,
    );
  }
}

if (require.main === module) {
  validateMakeSpec();
}

module.exports = { validateMakeSpec, validateImlString };
