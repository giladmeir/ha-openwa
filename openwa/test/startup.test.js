'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { initializeClient, closeClient, PairingTimeout } = require('../startup');

test('startup waits for ready, not merely initialize resolving', async () => {
  const client = new EventEmitter();
  client.initialize = async () => {};
  const started = initializeClient(client, 1000);
  assert.equal(client.listenerCount('ready'), 1);
  client.emit('ready');
  await started;
  assert.equal(client.listenerCount('ready'), 0);
});

test('unscanned or stalled pairing times out and releases its listener', async () => {
  const client = new EventEmitter();
  client.initialize = () => new Promise(() => {});
  await assert.rejects(initializeClient(client, 10), PairingTimeout);
  assert.equal(client.listenerCount('ready'), 0);
});

test('failed initialization does not leave a pending ready listener', async () => {
  const client = new EventEmitter();
  client.initialize = async () => { throw new Error('browser failed'); };
  await assert.rejects(initializeClient(client, 1000), /browser failed/);
  assert.equal(client.listenerCount('ready'), 0);
});

test('hung browser cleanup force-terminates Chromium after the grace period', async () => {
  const signals = [];
  const process = { exitCode: null, signalCode: null, kill: (signal) => signals.push(signal) };
  const client = { pupBrowser: { process: () => process }, destroy: () => new Promise(() => {}) };
  const logs = [];
  await closeClient(client, (...args) => logs.push(args), 10);
  assert.deepEqual(signals, ['SIGKILL']);
  assert.match(logs[0][1], /timed out/);
});
