// -----------------------------------------------------------------------------
// The dashboard widgets: valid for the core (budget, vocabulary), in every
// state (not configured, waiting, reachable, unreachable), with the names
// given in Gladys and the setting that hides the details.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { shortDuration } from '../src/widgets.js';
import { baseConfig, createAll, createWorld, later } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.app.stop());
  return w;
}

async function content(w, key, settings = {}, language = 'en') {
  const ack = await w.fake.widgetGet(key, { settings, language });
  assert.equal(ack.success, true, ack.error);
  const { content: result } = ack.data;
  assert.deepEqual(validateWidgetContent(result), [], JSON.stringify(result));
  assert.ok(result.components.length <= 8);
  assert.ok(result.components.filter((c) => c.type === 'text').length <= 2);
  return result;
}

test('fortigate widget: figures, details, and the setting that hides them', async (t) => {
  const w = await world(t);
  let c = await content(w, 'fortigate');
  assert.deepEqual(
    c.components.map((x) => x.value ?? x.type),
    [4, 58, 312, 'status'],
  );
  assert.deepEqual(
    c.components[3].items.map((i) => i.value),
    ['7.2.8 build1639', 'FortiGate 60F', '3 / 4'],
  );
  c = await content(w, 'fortigate', { show_details: false });
  assert.equal(c.components.length, 3);
});

test('fortigate widget: unreachable, unconfigured, in French', async (t) => {
  const w = await world(t);
  w.fortigate.goOffline();
  await later(w, 1);
  let c = await content(w, 'fortigate', {}, 'fr');
  assert.match(c.components[0].text, /ne répond pas/);
  assert.equal(c.components[1].items[0].value, 'Injoignable');
  await w.fake.configUpdated({ language: 'en' });
  c = await content(w, 'fortigate');
  assert.match(c.components[0].text, /Enter the address/);
});

test('presence widget: present first, away with the time since, filter', async (t) => {
  const w = await world(t, { config: baseConfig({ away_delay: 0 }) });
  await createAll(w);
  w.fortigate.leave('00:00:5E:00:53:22');
  await later(w, 90);
  let c = await content(w, 'presence');
  assert.equal(c.components[0].value, 2);
  assert.equal(c.components[0].unit, '/ 4');
  const items = c.components[1].items;
  assert.deepEqual(
    items.map((i) => [i.label, i.value]),
    [
      ['Device 00:00:5E:00:53:41', 'Present'],
      ['iPhone-de-Alice', 'Present'],
      ['LAPTOP-BOB', 'Away · 1 h'],
      ['Living-room-TV', 'Away'],
    ],
  );
  c = await content(w, 'presence', { show: 'present' });
  assert.equal(c.components[1].items.length, 2);
});

test('presence widget: nothing followed yet', async (t) => {
  const w = await world(t);
  const c = await content(w, 'presence', {}, 'de');
  assert.match(c.components[0].text, /Kein Gerät verfolgt/);
});

test('short durations', () => {
  assert.equal(shortDuration(59, 'en'), '0 min');
  assert.equal(shortDuration(3 * 3600, 'fr'), '3 h');
  assert.equal(shortDuration(26 * 3600, 'fr'), '1 j 2 h');
});
