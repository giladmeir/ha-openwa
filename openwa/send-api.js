'use strict';

const http = require('node:http');

function createSendApi({ haUrl, defaultTarget, send, status, log, fetchImpl = fetch, maxBytes = 5 * 1024 * 1024 }) {
  const validationUrl = new URL('/api/', haUrl);
  if (!['http:', 'https:'].includes(validationUrl.protocol)) throw new Error('Invalid Home Assistant URL');

  return http.createServer(async (req, res) => {
    const json = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    req.on('error', (err) => log('HTTP request error:', err.message));
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (req.method !== 'POST' || path !== '/api/send') return json(404, { ok: false, error: 'not found' });
      const authorization = req.headers.authorization;
      if (!authorization || !/^Bearer \S+$/i.test(authorization)) {
        return json(401, { ok: false, error: 'Home Assistant access token required' });
      }

      let verified;
      try {
        verified = await fetchImpl(validationUrl, {
          headers: { Authorization: authorization }, redirect: 'manual', signal: AbortSignal.timeout(10000),
        });
        if (verified.body) await verified.body.cancel();
      } catch (err) {
        log('Home Assistant authentication unavailable:', err.message);
        return json(503, { ok: false, error: 'Home Assistant authentication unavailable' });
      }
      if ([401, 403].includes(verified.status)) return json(401, { ok: false, error: 'invalid Home Assistant access token' });
      if (verified.status !== 200) {
        log('Home Assistant authentication returned HTTP', verified.status);
        return json(503, { ok: false, error: 'Home Assistant authentication unavailable' });
      }

      let bytes = 0;
      const chunks = [];
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > maxBytes) return json(413, { ok: false, error: 'payload too large' });
        chunks.push(chunk);
      }
      let data;
      try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return json(400, { ok: false, error: 'invalid JSON' });
      }
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return json(400, { ok: false, error: 'body must be a JSON object' });
      }
      data.to = data.to || defaultTarget;
      if (typeof data.to !== 'string' || !/^(?:\+?\d+|\d+(?:-\d+)?@(?:c\.us|g\.us|lid))$/.test(data.to)) {
        return json(400, { ok: false, error: 'valid recipient or default_send_to required' });
      }
      if (![data.message, data.image].some((value) => typeof value === 'string' && value.trim())) {
        return json(400, { ok: false, error: 'message or image required' });
      }
      for (const field of ['message', 'image', 'caption', 'filename', 'mimetype']) {
        if (data[field] !== undefined && typeof data[field] !== 'string') {
          return json(400, { ok: false, error: `${field} must be a string` });
        }
      }
      if (!status()) return json(503, { ok: false, error: 'WhatsApp not connected' });
      const result = await send(data);
      return json(result.ok ? 200 : 502, result);
    } catch (err) {
      log('HTTP send error:', err.message);
      if (!res.headersSent && !res.destroyed) json(500, { ok: false, error: 'send request failed' });
    }
  });
}

module.exports = { createSendApi };
