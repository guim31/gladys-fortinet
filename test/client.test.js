// -----------------------------------------------------------------------------
// The REST client: the envelope of FortiOS, its refusals sorted into kinds,
// and the HTTPS layer against a real local HTTPS server with a self-signed
// certificate (made with openssl; skipped where openssl is missing). The
// server only listens on 127.0.0.1: no request leaves the machine.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ENDPOINTS, FortiosClient, readEnvelope } from '../src/fortios/client.js';
import { ERROR_KINDS, FortiosError, networkError } from '../src/fortios/errors.js';
import { httpRequest } from '../src/fortios/http.js';
import { loadFixture } from './helpers/fakeFortigate.js';

const WHERE = 'GET /monitor/system/status';
const kindOf = (fn) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof FortiosError);
    return err.kind;
  }
  return null;
};
const answer = (status, body) => ({
  status,
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

test('a success envelope is returned whole', () => {
  const envelope = loadFixture('fortios-7.2')[ENDPOINTS.STATUS];
  assert.deepEqual(readEnvelope(answer(200, envelope), WHERE), envelope);
});

test('the refusals of FortiOS are sorted into kinds', () => {
  const error = (status) => ({ http_method: 'GET', status: 'error', http_status: status });
  assert.equal(
    kindOf(() => readEnvelope(answer(401, '<html>401</html>'), WHERE)),
    'auth',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(401, ''), WHERE)),
    'auth',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(403, error(403)), WHERE)),
    'permission',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(404, error(404)), WHERE)),
    'not_found',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(424, error(424)), WHERE)),
    'protocol',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(500, 'oops'), WHERE)),
    'protocol',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(302, ''), WHERE)),
    'no_api',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(200, '<html>login</html>'), WHERE)),
    'no_api',
  );
  assert.equal(
    kindOf(() => readEnvelope(answer(200, { status: 'success' }), WHERE)),
    'no_api',
  );
  // A 200 that says "error" inside.
  assert.equal(
    kindOf(() => readEnvelope(answer(200, { ...error(403), results: [] }), WHERE)),
    'permission',
  );
});

test('network errors: unreachable, certificate, wrong protocol', () => {
  const kind = (code, message = '') =>
    networkError(Object.assign(new Error(message), { code })).kind;
  assert.equal(kind('ECONNREFUSED'), ERROR_KINDS.UNREACHABLE);
  assert.equal(kind('ETIMEDOUT'), ERROR_KINDS.UNREACHABLE);
  assert.equal(kind('DEPTH_ZERO_SELF_SIGNED_CERT'), ERROR_KINDS.TLS);
  assert.equal(kind('ERR_SSL_WRONG_VERSION_NUMBER'), ERROR_KINDS.NO_API);
});

test('the client sends the token as a Bearer header, the VDOM as a parameter, GET only', async () => {
  const calls = [];
  const client = new FortiosClient({
    target: { protocol: 'https:', host: 'fe80::1', port: 8443 },
    token: 'tok',
    vdom: 'root',
    request: async (url, options) => {
      calls.push({ url, ...options });
      return answer(200, loadFixture('fortios-7.2')[ENDPOINTS.STATUS]);
    },
  });
  await client.get(ENDPOINTS.STATUS);
  assert.equal(calls[0].url, 'https://[fe80::1]:8443/api/v2/monitor/system/status?vdom=root');
  assert.equal(calls[0].method, 'GET');
  assert.deepEqual(calls[0].headers, { authorization: 'Bearer tok' });
});

test('an error message never carries the token', async () => {
  const client = new FortiosClient({
    target: { protocol: 'https:', host: '192.0.2.1', port: null },
    token: 'secret-token-value',
    request: async () => answer(401, 'denied secret?'),
  });
  await assert.rejects(client.get(ENDPOINTS.STATUS), (err) => {
    assert.equal(err.kind, 'auth');
    assert.ok(!err.message.includes('secret-token-value'));
    return true;
  });
});

// --- A real HTTPS server with a self-signed certificate -------------------------------

function selfSigned() {
  const dir = mkdtempSync(join(tmpdir(), 'gladys-fortinet-tls-'));
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=FGT60F',
        '-keyout',
        join(dir, 'key.pem'),
        '-out',
        join(dir, 'cert.pem'),
      ],
      { stdio: 'ignore' },
    );
  } catch {
    return null;
  }
  return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
}

const tls = selfSigned();

test(
  'HTTPS with a self-signed certificate: refused by default, accepted on option',
  { skip: !tls && 'openssl not available' },
  async (t) => {
    const seen = [];
    const server = createServer(tls, (req, res) => {
      seen.push(req.headers.authorization);
      res.setHeader('content-type', 'application/json');
      if (req.headers.authorization !== 'Bearer good') {
        res.statusCode = 401;
        res.end();
        return;
      }
      res.end(JSON.stringify(loadFixture('fortios-7.2')[req.url.split('?')[0].slice(7)]));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const target = { protocol: 'https:', host: '127.0.0.1', port: server.address().port };
    const client = (options) =>
      new FortiosClient({ target, request: httpRequest, timeoutMs: 5000, ...options });

    await assert.rejects(client({ token: 'good' }).get(ENDPOINTS.STATUS), (err) => {
      assert.equal(err.kind, ERROR_KINDS.TLS);
      return true;
    });
    const envelope = await client({ token: 'good', insecure: true }).get(ENDPOINTS.STATUS);
    assert.equal(envelope.serial, 'FGT60FTK00000001');
    await assert.rejects(client({ token: 'bad', insecure: true }).get(ENDPOINTS.STATUS), (err) => {
      assert.equal(err.kind, ERROR_KINDS.AUTH);
      return true;
    });
    assert.deepEqual(seen, ['Bearer good', 'Bearer bad']);
  },
);

test('nothing listening: unreachable', async () => {
  const client = new FortiosClient({
    target: { protocol: 'https:', host: '127.0.0.1', port: 9 },
    token: 't',
    timeoutMs: 2000,
  });
  await assert.rejects(client.get(ENDPOINTS.STATUS), (err) => {
    assert.equal(err.kind, ERROR_KINDS.UNREACHABLE);
    return true;
  });
});
