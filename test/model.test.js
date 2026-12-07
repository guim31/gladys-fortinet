// -----------------------------------------------------------------------------
// The readers of the FortiOS answers, on the fixtures and on odd values.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMac,
  parseDevices,
  parseResources,
  parseStatus,
  parseVersion,
} from '../src/fortios/model.js';
import { loadFixture } from './helpers/fakeFortigate.js';
import { FIXTURE_TIME } from './helpers/world.js';

const v7 = loadFixture('fortios-7.2');
const v6 = loadFixture('fortios-6.2');

test('system status: serial, version with build, model, host name', () => {
  assert.deepEqual(parseStatus(v7['/monitor/system/status']), {
    serial: 'FGT60FTK00000001',
    version: '7.2.8 build1639',
    major: 7,
    model: 'FortiGate 60F',
    hostname: 'FGT-HOME',
  });
  assert.equal(parseStatus(v6['/monitor/system/status']).major, 6);
  assert.deepEqual(parseStatus(null), {
    serial: null,
    version: null,
    major: null,
    model: null,
    hostname: null,
  });
  assert.equal(parseVersion('v7.4.3', undefined), '7.4.3');
});

test('resources: current CPU, memory and sessions', () => {
  assert.deepEqual(parseResources(v7['/monitor/system/resource/usage']), {
    cpu: 4,
    memory: 58,
    sessions: 312,
  });
  assert.deepEqual(parseResources({ results: { cpu: [{ current: 140.6 }], mem: 'x' } }), {
    cpu: 100,
    memory: null,
    sessions: null,
  });
  assert.deepEqual(parseResources(null), { cpu: null, memory: null, sessions: null });
});

test('7.x inventory: online flag, master MAC, WAN side excluded', () => {
  const clients = parseDevices(v7['/monitor/user/device/query'], FIXTURE_TIME);
  assert.deepEqual(
    [...clients.keys()],
    ['00:00:5E:00:53:21', '00:00:5E:00:53:22', '00:00:5E:00:53:30', '00:00:5E:00:53:41'],
  );
  const laptop = clients.get('00:00:5E:00:53:22');
  assert.equal(laptop.online, true);
  assert.equal(laptop.hostName, 'LAPTOP-BOB');
  assert.equal(laptop.lastSeenMs, FIXTURE_TIME - 40_000);
  assert.equal(clients.get('00:00:5E:00:53:30').online, false);
});

test('6.x inventory: online when seen less than 3 minutes ago', () => {
  const clients = parseDevices(v6['/monitor/user/device/select'], FIXTURE_TIME);
  assert.equal(clients.get('00:00:5E:00:53:61').online, true);
  assert.equal(clients.get('00:00:5E:00:53:61').hostName, 'Pixel-Carol');
  assert.equal(clients.get('00:00:5E:00:53:61').lastSeenMs, FIXTURE_TIME - 35_000);
  assert.equal(clients.get('00:00:5E:00:53:62').online, false);
  assert.equal(clients.get('00:00:5E:00:53:63').interface, 'dmz');
});

test('7.x: a last_seen that is not a Unix time means never, not "now"', () => {
  const clients = parseDevices(
    { results: [{ mac: '00:00:5e:00:53:50', is_online: false, last_seen: 0 }] },
    FIXTURE_TIME,
  );
  assert.equal(clients.get('00:00:5E:00:53:50').lastSeenMs, null);
});

test('merged MACs: the online one gives the address', () => {
  const clients = parseDevices(
    {
      results: [
        {
          mac: '00:00:5e:00:53:51',
          master_mac: '00:00:5e:00:53:50',
          is_online: false,
          ipv4_address: '192.0.2.5',
        },
        {
          mac: '00:00:5e:00:53:50',
          master_mac: '00:00:5e:00:53:50',
          is_online: true,
          ipv4_address: '192.0.2.6',
          os_name: 'iOS',
        },
      ],
    },
    FIXTURE_TIME,
  );
  const client = clients.get('00:00:5E:00:53:50');
  assert.equal(client.ip, '192.0.2.6');
  assert.equal(client.os, 'iOS');
  assert.equal(client.online, true);
});

test('odd inventories never throw', () => {
  assert.equal(parseDevices(null, 0).size, 0);
  assert.equal(parseDevices({ results: 'x' }, 0).size, 0);
  assert.equal(parseDevices({ results: [null, 3, { mac: 'nope' }, {}] }, 0).size, 0);
  assert.equal(normalizeMac('0000.5e00.5321'), '00:00:5E:00:53:21');
  assert.equal(normalizeMac('ff:ff:ff:ff:ff:ff'), null);
});
