// -----------------------------------------------------------------------------
// The hub against the fake FortiGate: presence and departure delay, FortiOS
// 6.x and 7.x, the scene events, the errors (wrong token, permission, VDOM,
// not a FortiGate), the scene action and the connection test, and the
// read-only promise (GET only).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VALID_TOKEN } from './helpers/fakeFortigate.js';
import {
  FakeFortigate,
  baseConfig,
  createAll,
  createClock,
  createWorld,
  ids,
  later,
} from './helpers/world.js';

const PHONE = '00:00:5E:00:53:21';
const LAPTOP = '00:00:5E:00:53:22';
const TV = '00:00:5E:00:53:30';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

const presence = (w, mac) => w.fake.lastState(ids(w.gladys).client(mac).feature('presence'));

test('FortiOS 7.x: the inventory lists the LAN clients, one per device, not the WAN side', async (t) => {
  const w = await world(t);
  const macs = w.fake.discoveredDevices
    .filter((device) => device.external_id.includes(':client:'))
    .map((device) => device.params.find((p) => p.name === 'MAC_ADDRESS').value);
  // Online first, then the most recently seen.
  assert.deepEqual(macs, [PHONE, '00:00:5E:00:53:41', LAPTOP, TV]);
  assert.ok(!macs.includes('00:00:5E:00:53:2A'), 'a second MAC of the laptop is the laptop');
  assert.ok(!macs.includes('00:00:5E:00:53:01'), 'the ISP box on the WAN side is no client');
  const [fortigate] = w.fake.discoveredDevices;
  assert.equal(fortigate.external_id, ids(w.gladys).fortigate().device);
  assert.equal(fortigate.name, 'FortiGate FGT-HOME');
  assert.equal(fortigate.model, 'FortiGate 60F');
  assert.ok(
    w.fortigate.requests.every((r) => r.method === 'GET'),
    'read only',
  );
  assert.ok(w.fortigate.requests.every((r) => r.authorization === `Bearer ${VALID_TOKEN}`));
});

test('FortiOS 6.x: user/device/query is missing, select is read, its ages give the presence', async (t) => {
  const w = await world(t, { fortigate: new FakeFortigate({ fixture: 'fortios-6.2' }) });
  await createAll(w);
  await later(w, 6);
  assert.equal(presence(w, '00:00:5E:00:53:61'), 1, 'seen 35 s ago');
  assert.equal(presence(w, '00:00:5E:00:53:63'), 1, 'seen 95 s ago');
  assert.equal(presence(w, '00:00:5E:00:53:62'), 0, 'seen 40 min ago');
  assert.equal(
    w.fake.lastState(ids(w.gladys).fortigate('fgt60e0000000002').feature('sessions')),
    1048,
  );
  // The query endpoint is not asked again at every reading.
  const queries = w.fortigate.requests.filter((r) => r.path === '/monitor/user/device/query');
  assert.equal(queries.length, 1);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true, ack.error);
  assert.match(ack.data.message.en, /FortiOS 6\.2\.15 build1378/);
  assert.match(ack.data.message.en, /FortiOS 6\.x \(user\/device\/select\)/);
  assert.doesNotMatch(ack.data.message.en, /Not readable/);
});

test('a client is away only once the departure delay has passed, and back at once', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 5 }) });
  await createAll(w);
  assert.equal(presence(w, LAPTOP), 1);
  w.fortigate.leave(LAPTOP);
  await later(w, 3);
  assert.equal(presence(w, LAPTOP), 1, 'within the delay');
  await later(w, 3);
  assert.equal(presence(w, LAPTOP), 0, 'after the delay');
  const lastSeen = w.fake.lastState(ids(w.gladys).client(LAPTOP).feature('last_seen'));
  assert.match(lastSeen, /^2026-12-07 \d\d:00$/, 'the exact last time it was seen');
  w.fortigate.join(LAPTOP);
  await later(w, 1);
  assert.equal(presence(w, LAPTOP), 1);
  assert.ok(w.fake.widgetRefreshes.includes('presence'));
});

test('an unreachable FortiGate never sends the household away', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.fortigate.goOffline();
  for (let i = 0; i < 6; i += 1) {
    await later(w, 5);
  }
  assert.equal(presence(w, PHONE), 1);
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /ne répond pas/);
});

test('"last seen" moves by steps while present: no new text at every reading', async (t) => {
  const w = await world(t);
  await createAll(w);
  const feature = ids(w.gladys).client(PHONE).feature('last_seen');
  const count = () => w.fake.states.filter((s) => s.device_feature_external_id === feature).length;
  const before = count();
  for (let i = 0; i < 20; i += 1) {
    w.clock.advance(30_000);
    await w.hub.pollAll();
  }
  assert.ok(count() - before <= 2, `${count() - before} texts in 10 minutes`);
});

test('unknown device: learnt on the first reading, fired for a new MAC only, once', async (t) => {
  const w = await world(t);
  assert.deepEqual(w.fake.sceneEvents, [], 'the first reading learns the network');
  w.fortigate.join('00:00:5E:00:53:99', { ip: '192.0.2.99', hostname: 'stranger' });
  await later(w, 1);
  await later(w, 1);
  const events = w.fake.sceneEvents.filter((e) => e.key === 'unknown_device_connected');
  assert.deepEqual(
    events.map((e) => e.data),
    [{ mac: '00:00:5E:00:53:99', ip: '192.0.2.99', host_name: 'stranger', interface: 'internal' }],
  );
  // A device of the inventory that was offline at the first reading is known.
  w.fortigate.join(TV);
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'unknown_device_connected').length, 1);
  // A new device listed offline fires once it shows up online.
  w.fortigate.join('00:00:5E:00:53:97');
  w.fortigate.leave('00:00:5E:00:53:97');
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'unknown_device_connected').length, 1);
  w.fortigate.join('00:00:5E:00:53:97');
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'unknown_device_connected').length, 2);
});

test('the known devices survive a restart (stored under /data)', async (t) => {
  const first = await createWorld();
  await first.app.stop();
  const fortigate = new FakeFortigate();
  fortigate.join('00:00:5E:00:53:98');
  const second = await world(t, { fortigate, dataDir: first.dataDir });
  const events = second.fake.sceneEvents.filter((e) => e.key === 'unknown_device_connected');
  assert.deepEqual(
    events.map((e) => e.data.mac),
    ['00:00:5E:00:53:98'],
  );
});

test('FortiGate unreachable after two readings, back with the length of the outage', async (t) => {
  const w = await world(t);
  w.fortigate.goOffline();
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.length, 0, 'one failed reading is not an outage');
  await later(w, 1);
  await later(w, 1);
  assert.deepEqual(
    w.fake.sceneEvents.map((e) => e.key),
    ['fortigate_unreachable'],
  );
  assert.match(w.fake.sceneEvents[0].data.reason, /ECONNREFUSED/);
  await later(w, 10);
  w.fortigate.goOnline();
  await later(w, 1);
  assert.deepEqual(w.fake.sceneEvents[1], { key: 'fortigate_back', data: { down_minutes: 13 } });
});

test('a FortiGate down from the start fires nothing', async (t) => {
  const fortigate = new FakeFortigate();
  fortigate.goOffline();
  const w = await world(t, { fortigate });
  await later(w, 1);
  await later(w, 1);
  assert.deepEqual(w.fake.sceneEvents, []);
});

test('a wrong token: 401, a clear status, and no retry before 5 minutes', async (t) => {
  const w = await world(t, { config: baseConfig({ api_token: 'nope' }) });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /token refused/);
  assert.deepEqual(Object.keys(w.fake.connectionStatus.message), ['en', 'fr', 'de', 'es']);
  await later(w, 1);
  assert.equal(w.fortigate.authFailures, 1);
  await later(w, 5);
  assert.equal(w.fortigate.authFailures, 2);
});

test('no permission on the device inventory: the FortiGate is read, presence is not', async (t) => {
  const fortigate = new FakeFortigate({
    tokens: { [VALID_TOKEN]: { denied: ['/monitor/user/device/query'] } },
  });
  const w = await world(t, { fortigate });
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.fake.discoveredDevices.length, 1, 'the FortiGate only');
  const ack = await w.fake.action('test_connection', {});
  assert.match(ack.data.message.en, /Not readable with this token: \/monitor\/user\/device\/query/);
});

test('a permission withdrawn later: presence is no longer answered from old data', async (t) => {
  const fortigate = new FakeFortigate();
  const w = await world(t, { fortigate });
  await createAll(w);
  fortigate.tokens[VALID_TOKEN].denied = ['/monitor/user/device/query'];
  await later(w, 1);
  const ack = await w.fake.sceneAction('get_present_devices', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /lacks a read permission/);
});

test('a command sent to a feature is refused in four languages', async (t) => {
  const w = await world(t);
  await createAll(w);
  const [device] = w.fake.discoveredDevices;
  const ack = await w.fake.setValue(device, device.features[0], 1);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Lecture seule/);
});

test('the VDOM is sent with every request; an unknown VDOM says so', async (t) => {
  const w = await world(t, { config: baseConfig({ vdom: 'root' }) });
  assert.ok(w.fortigate.requests.every((r) => r.query.vdom === 'root'));
  await w.fake.configUpdated(baseConfig({ vdom: 'guests' }));
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.en, /VDOM/);
  await w.fake.configUpdated(baseConfig({ vdom: 'bad name!' }));
  assert.match(w.fake.connectionStatus.message.en, /VDOM name not understood/);
});

test('another web server at the address: "no FortiOS REST API here"', async (t) => {
  const fortigate = new FakeFortigate();
  fortigate.mode = 'login';
  const w = await world(t, { fortigate });
  assert.match(w.fake.connectionStatus.message.en, /no FortiOS REST API here/);
});

test('missing configuration: a status asking for it, and no request', async (t) => {
  const w = await world(t, { config: { language: 'en' } });
  assert.match(w.fake.connectionStatus.message.en, /Enter the address/);
  await w.fake.configUpdated({ host: 'https://', api_token: 'x' });
  assert.match(w.fake.connectionStatus.message.en, /Address not understood/);
  await w.fake.configUpdated({ host: '192.0.2.1' });
  assert.match(w.fake.connectionStatus.message.en, /Enter the token/);
  assert.equal(w.fortigate.requests.length, 0);
});

test('the port field and an address with its own port', async (t) => {
  const w = await world(t, { config: baseConfig({ port: 8443 }) });
  assert.equal(w.fake.discoveredDevices[0].params[0].value, 'https://192.0.2.1:8443');
  await w.fake.configUpdated(baseConfig({ host: 'https://192.0.2.1:10443/ng', port: 8443 }));
  assert.equal(w.hub.client.base, 'https://192.0.2.1:10443/api/v2');
});

test('a device added later gets its states at once, and its widget is refreshed', async (t) => {
  const w = await world(t);
  const phone = w.fake.discoveredDevices.find((d) => d.name === 'iPhone-de-Alice');
  await w.fake.deviceCreated(phone);
  assert.equal(presence(w, PHONE), 1);
  const ip = ids(w.gladys).client(PHONE).feature('ip_address');
  assert.equal(w.fake.lastState(ip), '192.0.2.21');
  assert.ok(w.fake.widgetRefreshes.includes('presence'));
  await w.fake.deviceUpdated({ ...phone, name: "Alice's phone" });
  const ack = await w.fake.widgetGet('presence', { settings: {} });
  assert.equal(ack.data.content.components[1].items[0].label, "Alice's phone");
});

test('scene action: who is home, read now', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  await createAll(w);
  w.fortigate.leave(LAPTOP);
  const ack = await w.fake.sceneAction('get_present_devices', {});
  assert.equal(ack.success, true, ack.error);
  assert.equal(ack.data.outputs.count, 2);
  assert.equal(ack.data.outputs.names, 'iPhone-de-Alice, Device 00:00:5E:00:53:41');
});

test('scene action failures are errors (red), in four languages', async (t) => {
  const w = await world(t);
  let ack = await w.fake.sceneAction('get_present_devices', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun appareil suivi/);
  await createAll(w);
  w.fortigate.goOffline();
  ack = await w.fake.sceneAction('get_present_devices', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
  assert.match(ack.error.de, /antwortet/);
});

test('connection test: a success is returned, a failure is thrown', async (t) => {
  const w = await world(t);
  let ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /Connecté à FortiGate FGT-HOME/);
  await w.fake.configUpdated(baseConfig({ allow_self_signed: false, api_token: 'bad' }));
  ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /jeton refusé/);
  assert.match(ack.error.en, /HTTP 401/);
});

test('a heartbeat republishes unchanged values; present clients more often', async (t) => {
  const clock = createClock();
  const w = await world(t, { clock });
  await createAll(w);
  const cpu = ids(w.gladys).fortigate().feature('cpu_usage');
  const count = (id) => w.fake.states.filter((s) => s.device_feature_external_id === id);
  const cpuBefore = count(cpu).length;
  const presenceId = ids(w.gladys).client(PHONE).feature('presence');
  const presenceBefore = count(presenceId).length;
  await later(w, 1);
  assert.equal(count(cpu).length, cpuBefore, 'unchanged: not sent again');
  await later(w, 2);
  assert.equal(count(presenceId).length, presenceBefore + 1, 'present: every 2 minutes');
  await later(w, 6 * 60);
  assert.equal(count(cpu).length, cpuBefore + 1, 'heartbeat after 6 hours');
});
