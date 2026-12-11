'use strict';

class PairingTimeout extends Error {}

async function closeClient(client, log, graceMs = 5000) {
  const browserProcess = client.pupBrowser?.process();
  let timer;
  try {
    await Promise.race([
      client.destroy(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Browser shutdown timed out')), graceMs);
      }),
    ]);
  } catch (err) {
    log('Browser cleanup:', err.message);
  } finally {
    clearTimeout(timer);
    if (browserProcess && browserProcess.exitCode === null && browserProcess.signalCode === null) {
      browserProcess.kill('SIGKILL');
    }
  }
}

async function initializeClient(client, timeoutMs) {
  let timer;
  let ready;
  try {
    await Promise.race([
      Promise.all([
        new Promise((resolve) => { ready = resolve; client.once('ready', ready); }),
        client.initialize(),
      ]),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new PairingTimeout('WhatsApp pairing timed out; restart the add-on to try again')), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    client.removeListener('ready', ready);
  }
}

module.exports = { closeClient, initializeClient, PairingTimeout };
