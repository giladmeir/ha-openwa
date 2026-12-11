'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const http = require('node:http');
const { createSendApi } = require('../send-api');

async function setup(t, overrides = {}) {
  const sent = [];
  const auth = [];
  const ha = http.createServer((req, res) => {
    auth.push({ path: req.url, token: req.headers.authorization });
    res.writeHead(req.headers.authorization === 'Bearer ha-test-token' ? 200 : 401);
    res.end('{}');
  });
  ha.listen(0, '127.0.0.1');
  await once(ha, 'listening');
  const api = createSendApi({
    haUrl: `http://127.0.0.1:${ha.address().port}`,
    defaultTarget: '123456789@g.us',
    send: async (data) => { sent.push(data); return { ok: true, chatId: data.to }; },
    status: () => true,
    log: () => {},
    ...overrides,
  });
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => Promise.all([ha, api].map((server) => new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  }))));
  const post = (body, headers = { Authorization: 'Bearer ha-test-token' }) => fetch(
    `http://127.0.0.1:${api.address().port}/api/send`,
    { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) },
  );
  return { sent, auth, post };
}

test('validates a Home Assistant token and relays to the configured group', async (t) => {
  const { post, sent, auth } = await setup(t);
  const response = await post({ message: 'Deployment complete' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, chatId: '123456789@g.us' });
  assert.deepEqual(sent, [{ message: 'Deployment complete', to: '123456789@g.us' }]);
  assert.deepEqual(auth, [{ path: '/api/', token: 'Bearer ha-test-token' }]);
});

test('rejects missing credentials, legacy API-key header and tokens HA rejects', async (t) => {
  const { post, sent } = await setup(t);
  for (const headers of [{}, { 'X-API-Key': 'old-key' }, { Authorization: 'Bearer old-key' }]) {
    assert.equal((await post({ message: 'Must not send' }, headers)).status, 401);
  }
  assert.equal(sent.length, 0);
});

test('fails closed when HA is unavailable or redirects to a login page', async (t) => {
  for (const fetchImpl of [async () => { throw new Error('offline'); }, async () => ({ status: 302 })]) {
    const { post, sent } = await setup(t, { fetchImpl });
    assert.equal((await post({ message: 'Must not send' })).status, 503);
    assert.equal(sent.length, 0);
  }
});

test('rejects invalid input and oversized payloads without sending', async (t) => {
  const { post, sent } = await setup(t, { maxBytes: 100 });
  for (const body of ['{', 'null', '[]', '{}', { message: 42 }, { message: 'x', to: 'bad@target' }]) {
    assert.equal((await post(body)).status, 400);
  }
  assert.equal((await post({ message: 'x'.repeat(150) })).status, 413);
  assert.equal(sent.length, 0);
});

test('reports disconnected WhatsApp and send failures, never success', async (t) => {
  const disconnected = await setup(t, { status: () => false });
  assert.equal((await disconnected.post({ message: 'Test' })).status, 503);
  assert.equal(disconnected.sent.length, 0);
  const failed = await setup(t, { send: async () => ({ ok: false, error: 'send failed' }) });
  assert.equal((await failed.post({ message: 'Test' })).status, 502);
});
