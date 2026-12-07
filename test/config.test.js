// -----------------------------------------------------------------------------
// Normalization of the configuration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, displayUrl, normalizeConfig, parseTarget } from '../src/config.js';

test('defaults', () => {
  const config = normalizeConfig({});
  assert.equal(config.target, null);
  assert.equal(config.pollIntervalMs, 30_000);
  assert.equal(config.awayDelayMs, 5 * 60_000);
  assert.equal(config.language, 'fr');
  assert.equal(config.allowSelfSigned, DEFAULT_CONFIG.allow_self_signed);
  assert.equal(config.vdom, '');
});

test('addresses: bare, with scheme, with port, IPv6, refused', () => {
  assert.deepEqual(parseTarget('192.0.2.1'), { protocol: 'https:', host: '192.0.2.1', port: null });
  assert.deepEqual(parseTarget('192.0.2.1', 8443), {
    protocol: 'https:',
    host: '192.0.2.1',
    port: 8443,
  });
  assert.deepEqual(parseTarget('https://fw.example:10443/login', 8443).port, 10443);
  assert.deepEqual(parseTarget('https://fw.example:443', 8443).port, null, 'typed :443 wins');
  assert.deepEqual(parseTarget('http://192.0.2.1', 443).protocol, 'http:');
  assert.equal(displayUrl(parseTarget('[2001:db8::1]', 8443)), 'https://[2001:db8::1]:8443');
  assert.equal(parseTarget('ftp://192.0.2.1'), null);
  assert.equal(parseTarget('https://admin:pw@192.0.2.1'), null);
  assert.equal(parseTarget(''), null);
});

test('numbers from strings, bounds, VDOM names, token trimmed', () => {
  const config = normalizeConfig({
    host: '192.0.2.1',
    port: '8443',
    away_delay: '2,6',
    poll_interval: 10,
    vdom: ' guests ',
    api_token: '  abc  ',
    allow_self_signed: 'true',
  });
  assert.equal(config.target.port, 8443);
  assert.equal(config.awayDelayMs, 3 * 60_000);
  assert.equal(config.pollIntervalMs, 10_000);
  assert.equal(config.vdom, 'guests');
  assert.equal(config.token, 'abc');
  assert.equal(config.allowSelfSigned, true);
  assert.equal(normalizeConfig({ away_delay: 999 }).awayDelayMs, 60 * 60_000);
  assert.equal(normalizeConfig({ port: 0 }).target, null);
  assert.equal(normalizeConfig({ vdom: 'a b' }).invalidVdom, true);
  assert.equal(normalizeConfig({ poll_interval: '7' }).pollIntervalMs, 30_000);
});
