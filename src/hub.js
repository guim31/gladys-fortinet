// -----------------------------------------------------------------------------
// The FortiGate hub: the REST API of one FortiGate, read on a timer of the
// container (the interval chosen in the configuration), its states published
// to Gladys when they change, its scene events fired on transitions.
//
// Gladys never polls these devices (should_poll: false): Gladys 5.2 does not
// reliably poll external devices (GladysAssistant/Gladys#3198), and the scene
// events must fire even for a FortiGate whose device was not added.
// Read only: nothing but GET requests ever reaches the FortiGate.
// (Adapted from guim31/gladys-pfsense.)
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import { displayUrl } from './config.js';
import {
  DEVICE_TYPES,
  FEATURE_KEYS,
  buildClientDevice,
  buildFortigateDevice,
  clientIds,
  fortigateIds,
  fortigateName,
  parseDeviceId,
  paramOf,
  slugify,
} from './devices.js';
import { ENDPOINTS, FortiosClient } from './fortios/client.js';
import { ERROR_KINDS, FortiosError } from './fortios/errors.js';
import { normalizeMac, parseDevices, parseResources, parseStatus } from './fortios/model.js';
import { PresenceTracker } from './presence.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  inEvery,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'fortinet-hub' });

export const WIDGET_KEYS = Object.freeze({
  FORTIGATE: 'fortigate',
  PRESENCE: 'presence',
});

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  UNKNOWN_DEVICE: 'unknown_device_connected',
  UNREACHABLE: 'fortigate_unreachable',
  BACK: 'fortigate_back',
});

export const HUB_TIMINGS = {
  // The discovery list follows the clients seen, at most this often.
  discoveryMs: 5 * 60_000,
  // A refused token is tried again this late, not at every reading: FortiOS
  // locks out an address after a few failed logins.
  authRetryMs: 5 * 60_000,
  // A present client is published again this often: the "Check presence"
  // scene action of Gladys reads the date of the last value received.
  presentRefreshMs: 2 * 60_000,
  // Any other unchanged value is published again this often, so Gladys never
  // shows it as "no recent value".
  heartbeatMs: 6 * 60 * 60_000,
  // While a client is present, its "last seen" moves by steps of this length
  // (a new text at every reading would flood Gladys for nothing).
  lastSeenStepMs: 10 * 60_000,
  // A known MAC seen online again has its date refreshed at most this often.
  knownRefreshMs: 60 * 60_000,
  // A client seen this long ago leaves the discovery list.
  clientMemoryMs: 7 * 24 * 60 * 60_000,
  readTimeoutMs: 10_000,
};

const MAX_STATES_PER_REQUEST = 100;
const MAX_DISCOVERED_CLIENTS = 250;
const MAX_KNOWN_MACS = 5000;
// "Unknown device connected" events per reading at most: a new network
// segment never floods the scenes.
const MAX_UNKNOWN_EVENTS = 5;
// Readings in a row without an answer before "FortiGate unreachable" fires:
// one timeout under load is not an outage.
const UNREACHABLE_READINGS = 2;

// An endpoint the token may not read (permission), or that this FortiOS
// lacks: skipped, never an outage.
const optional = (err) =>
  err instanceof FortiosError &&
  (err.kind === ERROR_KINDS.NOT_FOUND || err.kind === ERROR_KINDS.PERMISSION);

const sessionSignature = (config) =>
  JSON.stringify([config.target, config.token, config.allowSelfSigned, config.vdom]);

const pad = (n) => String(n).padStart(2, '0');

/** "2026-12-07 14:32", in the time zone of Gladys (TZ, set by the supervisor). */
export function formatTime(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export class FortigateHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} options.store persistence (src/store.js)
   * @param {object} [options.seams] { request } network seam (tests)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, store, seams = {}, timers = true, timings, now }) {
    this.gladys = gladys;
    this.store = store;
    this.seams = seams;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    this.client = null;
    this.signature = null;
    this.fortigate = null;
    this.resetReading();
    this.saved = { knownMacs: {}, baselined: false };
    /** Last value published per feature external id: { key, at }. */
    this.published = new Map();
    this.transports = new Map();
    this.connection = null;
    this.discoveryKey = null;
    this.discoveryAt = 0;
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  /** Forget what was read from the FortiGate (a new FortiGate, a new token). */
  resetReading() {
    this.snapshot = {
      reachable: null,
      error: null,
      resources: null,
      devicesRead: false,
      counts: { online: 0, total: 0 },
      // Endpoints this token may not read: listed by the connection test.
      unavailable: new Set(),
    };
    this.legacy = false;
    this.clients = new Map();
    this.lastClients = new Map();
    this.retryAfter = 0;
    this.everReached = false;
    this.failures = 0;
    this.downSince = null;
    this.downFired = false;
    this.presence = new PresenceTracker({
      awayDelayMs: this.config?.awayDelayMs ?? 0,
      now: () => this.now(),
    });
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (FortiGate connected, lost, back). A problem
  // that repeats every reading is logged once at its own level, then at debug
  // until it clears. LOG_LEVEL=debug shows everything.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key, message) {
    if (this.warned.delete(key) && message) {
      logger.info(message);
    }
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.saved = {
      knownMacs:
        saved.knownMacs && typeof saved.knownMacs === 'object' && !Array.isArray(saved.knownMacs)
          ? saved.knownMacs
          : {},
      baselined: saved.baselined === true,
    };
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.transports.clear();
    this.connection = null;
    this.discoveryKey = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    const signature = sessionSignature(config);
    if (signature !== this.signature) {
      this.signature = signature;
      this.client = null;
      if (JSON.stringify(previous?.target) !== JSON.stringify(config.target)) {
        this.fortigate = null;
      }
      this.resetReading();
      this.warned.clear();
    }
    this.presence.awayDelayMs = config.awayDelayMs;
    this.discoveryKey = null;
    try {
      await this.pollAll();
    } finally {
      // Whatever happened, the timer keeps reading.
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.polling?.catch(() => {});
    await this.store.flush();
  }

  configured() {
    return Boolean(this.config?.target && this.config.token && !this.config.invalidVdom);
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.configured()) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', `Reading failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Reading the FortiGate ---------------------------------------------------

  /** One reading; concurrent calls share it. */
  pollAll() {
    this.polling ??= this.poll().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Gladys asks for a refresh (onPoll): a reading covers every device. */
  async pollDevice() {
    if (!this.timersEnabled || !this.pollTimer) {
      await this.pollAll();
    }
  }

  async poll() {
    if (!this.configured()) {
      await this.publishConnectionStatus();
      return;
    }
    if (this.now() < this.retryAfter) {
      return;
    }
    let reading;
    try {
      if (!this.client) {
        this.client = this.createClient();
        this.legacy = false;
      }
      reading = await this.read();
    } catch (err) {
      if (!(err instanceof FortiosError)) {
        throw err;
      }
      await this.applyFailure(err);
      return;
    }
    await this.applyReading(reading);
  }

  createClient() {
    return new FortiosClient({
      target: this.config.target,
      token: this.config.token,
      vdom: this.config.vdom,
      insecure: this.config.allowSelfSigned,
      request: this.seams.request,
      timeoutMs: this.timings.readTimeoutMs,
    });
  }

  /** Soft read: an endpoint the token may not read returns null, and is noted. */
  async soft(path) {
    try {
      const data = await this.client.get(path);
      this.snapshot.unavailable.delete(path);
      return data;
    } catch (err) {
      if (!optional(err)) {
        throw err;
      }
      if (!this.snapshot.unavailable.has(path)) {
        this.snapshot.unavailable.add(path);
        logger.debug(`${path} not read: ${err.message}`);
      }
      return null;
    }
  }

  /** The device inventory: `query` (6.4+), else `select` (6.0, 6.2). */
  async readDevices() {
    if (!this.legacy) {
      try {
        const data = await this.client.get(ENDPOINTS.DEVICES);
        this.snapshot.unavailable.delete(ENDPOINTS.DEVICES);
        return data;
      } catch (err) {
        if (!(err instanceof FortiosError && err.kind === ERROR_KINDS.NOT_FOUND)) {
          if (!optional(err)) {
            throw err;
          }
          // No "User & Device" read permission: presence is unavailable.
          if (!this.snapshot.unavailable.has(ENDPOINTS.DEVICES)) {
            this.snapshot.unavailable.add(ENDPOINTS.DEVICES);
            logger.debug(`${ENDPOINTS.DEVICES} not read: ${err.message}`);
          }
          return null;
        }
        this.legacy = true;
        logger.debug('user/device/query not found: FortiOS 6.x device list');
      }
    }
    return this.soft(ENDPOINTS.DEVICES_LEGACY);
  }

  async read() {
    const at = this.now();
    let status;
    try {
      status = parseStatus(await this.client.get(ENDPOINTS.STATUS));
    } catch (err) {
      // Not even the status: a wrong address, token or VDOM. Identify again.
      this.client = null;
      throw err;
    }
    const resources = parseResources(await this.soft(ENDPOINTS.RESOURCES));
    const inventory = await this.readDevices();
    return {
      at,
      status,
      resources,
      devices: inventory === null ? null : parseDevices(inventory, at),
    };
  }

  label() {
    return this.fortigate
      ? `FortiGate ${fortigateName(this.fortigate)}`
      : `FortiGate ${displayUrl(this.config.target)}`;
  }

  async applyFailure(err) {
    const wasError = this.snapshot.error?.kind;
    const wasReachable = this.snapshot.reachable;
    this.snapshot.error = { kind: err.kind, message: err.message };
    this.snapshot.reachable = false;
    // One warning when the problem starts (or changes), not one per reading.
    if (wasError !== err.kind) {
      logger.warn(`${this.label()}: ${err.message}`);
    } else {
      logger.debug(`${this.label()}: ${err.message} (again)`);
    }
    if (err.kind === ERROR_KINDS.AUTH || err.kind === ERROR_KINDS.PERMISSION) {
      this.retryAfter = this.now() + this.timings.authRetryMs;
    }
    if (err.kind !== ERROR_KINDS.UNREACHABLE) {
      // A configuration problem: identify the FortiGate again next time.
      this.client = null;
    }
    if (err.kind === ERROR_KINDS.UNREACHABLE && this.everReached) {
      this.failures += 1;
      this.downSince ??= this.now();
      if (this.failures === UNREACHABLE_READINGS && !this.downFired) {
        this.downFired = true;
        await this.fire(TRIGGERS.UNREACHABLE, { reason: err.message.slice(0, 100) });
      }
    }
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (wasReachable !== false) {
      this.refreshWidgets();
    }
  }

  async applyReading(reading) {
    const now = reading.at;
    const { status } = reading;
    const id = slugify(status.serial ?? '') || `host_${slugify(this.config.target.host)}`;
    if (this.fortigate && this.fortigate.id !== id) {
      // Another FortiGate at the same address: start over.
      logger.info(`${this.label()}: another FortiGate answers at this address`);
      this.resetReading();
    }
    this.fortigate = {
      id,
      serial: status.serial,
      hostname: status.hostname,
      model: status.model,
      version: status.version,
      address: displayUrl(this.config.target),
    };

    if (this.snapshot.error) {
      logger.info(`${this.label()}: connection restored`);
    } else if (this.snapshot.reachable !== true) {
      logger.info(`${this.label()}: connected (FortiOS ${status.version ?? '?'})`);
    }
    if (this.downFired) {
      const downMinutes = Math.round((now - (this.downSince ?? now)) / 60_000);
      await this.fire(TRIGGERS.BACK, { down_minutes: downMinutes });
    }
    const wasReachable = this.snapshot.reachable;
    this.snapshot.error = null;
    this.snapshot.reachable = true;
    this.snapshot.resources = reading.resources;
    this.retryAfter = 0;
    this.everReached = true;
    this.failures = 0;
    this.downSince = null;
    this.downFired = false;

    const widgetsChanged = new Set(wasReachable === true ? [] : Object.values(WIDGET_KEYS));
    if (this.snapshot.devicesRead !== Boolean(reading.devices)) {
      widgetsChanged.add(WIDGET_KEYS.PRESENCE);
    }
    // Presence is only answered from a fresh inventory (a permission can be withdrawn).
    this.snapshot.devicesRead = Boolean(reading.devices);
    if (!reading.devices) {
      this.snapshot.counts = { online: 0, total: 0 };
    }
    if (reading.devices) {
      const clients = reading.devices;
      this.lastClients = clients;
      for (const client of clients.values()) {
        const known = this.clients.get(client.mac);
        this.clients.set(client.mac, {
          ...known,
          ...Object.fromEntries(Object.entries(client).filter(([, value]) => value !== null)),
          listedAt: now,
        });
      }
      for (const [mac, client] of this.clients) {
        if (now - (client.listedAt ?? 0) > this.timings.clientMemoryMs) {
          this.clients.delete(mac);
        }
      }
      this.snapshot.counts = {
        online: [...clients.values()].filter((client) => client.online).length,
        total: clients.size,
      };
      if (this.presence.update(this.followedClients(), clients).length > 0) {
        widgetsChanged.add(WIDGET_KEYS.PRESENCE);
      }
      await this.detectUnknownDevices(clients, now);
    }

    await this.publishDevices();
    await this.publishStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    for (const key of widgetsChanged) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  /**
   * Fire "unknown device connected" for a MAC address that was never in the
   * inventory of the FortiGate. The first reading learns the whole inventory
   * (offline devices included: FortiOS keeps days of history), without firing.
   * Known MACs carry the last time they were seen online, so the oldest
   * forgotten first are the ones gone for longest.
   */
  async detectUnknownDevices(clients, now) {
    const known = this.saved.knownMacs;
    let changed = false;
    let fired = 0;
    for (const client of clients.values()) {
      if (client.mac in known) {
        // Refreshed at most hourly: the file is not rewritten at every reading.
        if (client.online && now - known[client.mac] >= this.timings.knownRefreshMs) {
          known[client.mac] = now;
          changed = true;
        }
        continue;
      }
      if (this.saved.baselined && !client.online) {
        continue; // fires when it shows up online
      }
      known[client.mac] = now;
      changed = true;
      if (!this.saved.baselined) {
        continue; // the first reading learns the network as it is
      }
      logger.info(`${this.label()}: new device on the network`);
      if (fired < MAX_UNKNOWN_EVENTS) {
        fired += 1;
        await this.fire(TRIGGERS.UNKNOWN_DEVICE, {
          mac: client.mac,
          ip: client.ip ?? '',
          host_name: client.hostName ?? '',
          interface: client.interface ?? '',
        });
      }
    }
    if (!this.saved.baselined) {
      this.saved.baselined = true;
      changed = true;
    }
    const macs = Object.keys(known);
    if (macs.length > MAX_KNOWN_MACS) {
      // The longest unseen first.
      macs
        .sort((a, b) => known[a] - known[b])
        .slice(0, macs.length - MAX_KNOWN_MACS)
        .forEach((mac) => delete known[mac]);
    }
    if (changed) {
      this.store.save(this.saved);
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices -------------------------------------------------------------------

  /** The devices the user added to Gladys, by type. */
  createdDevices(type) {
    return (this.gladys.devices ?? []).filter(
      (device) => parseDeviceId(this.gladys, device.external_id)?.type === type,
    );
  }

  /** MAC address of a client device of Gladys. */
  macOf(device) {
    return (
      normalizeMac(paramOf(device, 'MAC_ADDRESS')) ??
      normalizeMac(parseDeviceId(this.gladys, device.external_id)?.id)
    );
  }

  /** MAC addresses of the clients added to Gladys. */
  followedClients() {
    return this.createdDevices(DEVICE_TYPES.CLIENT)
      .map((device) => this.macOf(device))
      .filter(Boolean);
  }

  discoveredClients() {
    const followed = new Set(this.followedClients());
    const list = [...this.clients.values()];
    // The followed ones first (always listed), then the online ones, then the most recent.
    list.sort(
      (a, b) =>
        Number(followed.has(b.mac)) - Number(followed.has(a.mac)) ||
        Number(b.online) - Number(a.online) ||
        (b.lastSeenMs ?? 0) - (a.lastSeenMs ?? 0) ||
        a.mac.localeCompare(b.mac),
    );
    const result = list.slice(0, MAX_DISCOVERED_CLIENTS);
    for (const mac of followed) {
      if (!this.clients.has(mac)) {
        result.push({ mac, hostName: null });
      }
    }
    return result;
  }

  async publishDevices({ force = false } = {}) {
    const language = this.config.language;
    const devices = [];
    if (this.fortigate) {
      devices.push(buildFortigateDevice(this.gladys, this.fortigate, language));
    }
    const clients = this.discoveredClients();
    devices.push(...clients.map((client) => buildClientDevice(this.gladys, client, language)));

    // The FortiGate publishes at once; the client list at most every few minutes.
    const structure = JSON.stringify(devices.slice(0, devices.length - clients.length));
    // The names too: a host name FortiOS learns later renames the proposal.
    const members = clients
      .map((client) => `${client.mac}=${client.hostName ?? ''}`)
      .sort()
      .join(',');
    const key = `${structure}|${members}`;
    if (!force && key === this.discoveryKey) {
      return;
    }
    const structureChanged = !this.discoveryKey?.startsWith(`${structure}|`);
    if (!force && !structureChanged && this.now() - this.discoveryAt < this.timings.discoveryMs) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveryKey = key;
      this.discoveryAt = this.now();
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the FortiGate, publish everything again. */
  async rediscover() {
    await this.pollAll();
    await this.publishDevices({ force: true });
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    for (const feature of device.features ?? []) {
      this.published.delete(feature.external_id);
    }
    const parsed = parseDeviceId(this.gladys, device.external_id);
    if (parsed?.type === DEVICE_TYPES.CLIENT && this.snapshot.reachable) {
      // Follow it at once, from the last reading.
      this.presence.update(this.followedClients(), this.lastClients);
    }
    await this.publishStates();
    if (parsed) {
      this.gladys.requestWidgetRefresh(
        parsed.type === DEVICE_TYPES.CLIENT ? WIDGET_KEYS.PRESENCE : WIDGET_KEYS.FORTIGATE,
      );
    }
  }

  /** Renamed or deleted in Gladys: the widgets show the names of Gladys. */
  onDeviceChanged(device) {
    const parsed = parseDeviceId(this.gladys, device?.external_id);
    if (parsed) {
      this.gladys.requestWidgetRefresh(
        parsed.type === DEVICE_TYPES.CLIENT ? WIDGET_KEYS.PRESENCE : WIDGET_KEYS.FORTIGATE,
      );
    }
  }

  // --- Publishing to Gladys ------------------------------------------------------------

  /** The "last seen" text of a followed client, or null. */
  lastSeenOf(mac) {
    const record = this.presence.get(mac);
    const seen = record?.lastSeen ?? this.clients.get(mac)?.lastSeenMs ?? null;
    if (seen === null) {
      return null;
    }
    // Present: by steps, so the text does not change at every reading.
    const step = this.timings.lastSeenStepMs;
    return formatTime(record?.present === 1 ? Math.floor(seen / step) * step : seen);
  }

  /** Every value to publish: { externalId, value, heartbeat }. */
  stateEntries() {
    const entries = [];
    const add = (externalId, value, heartbeat = this.timings.heartbeatMs) => {
      if (value === null || value === undefined || value === '') {
        return;
      }
      entries.push({
        externalId,
        value: typeof value === 'string' ? { text: value.slice(0, 250) } : value,
        heartbeat,
      });
    };
    if (this.fortigate && this.snapshot.reachable) {
      const ids = fortigateIds(this.gladys, this.fortigate.id);
      const resources = this.snapshot.resources;
      add(ids.feature(FEATURE_KEYS.CPU), resources?.cpu);
      add(ids.feature(FEATURE_KEYS.MEMORY), resources?.memory);
      add(ids.feature(FEATURE_KEYS.SESSIONS), resources?.sessions);
      add(ids.feature(FEATURE_KEYS.VERSION), this.fortigate.version);
    }
    for (const mac of this.followedClients()) {
      const ids = clientIds(this.gladys, mac);
      const present = this.presence.presence(mac);
      add(
        ids.feature(FEATURE_KEYS.PRESENCE),
        present,
        present === 1 ? this.timings.presentRefreshMs : this.timings.heartbeatMs,
      );
      const client = this.clients.get(mac);
      add(ids.feature(FEATURE_KEYS.IP), client?.ip);
      add(ids.feature(FEATURE_KEYS.INTERFACE), client?.interface);
      add(ids.feature(FEATURE_KEYS.LAST_SEEN), this.lastSeenOf(mac));
    }
    return entries;
  }

  /** Publish the values that changed (or whose heartbeat is due), for the added devices only. */
  async publishStates() {
    const created = new Set(
      (this.gladys.devices ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const now = this.now();
    const keyOf = (value) => (typeof value === 'object' ? `text:${value.text}` : value);
    const due = this.stateEntries().filter(({ externalId, value, heartbeat }) => {
      if (!created.has(externalId)) {
        return false; // Gladys would drop it, and count it in its quota
      }
      const last = this.published.get(externalId);
      return !last || last.key !== keyOf(value) || now - last.at >= heartbeat;
    });
    for (let at = 0; at < due.length; at += MAX_STATES_PER_REQUEST) {
      const batch = due.slice(at, at + MAX_STATES_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) =>
            typeof value === 'object'
              ? { device_feature_external_id: externalId, text: value.text }
              : { device_feature_external_id: externalId, state: value },
          ),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, { key: keyOf(value), at: now });
        }
        this.resolved('states');
      } catch (err) {
        this.problem('states', `States refused by Gladys: ${err.message}`);
      }
    }
  }

  async publishTransports() {
    if (this.snapshot.reachable === null || !this.fortigate) {
      return;
    }
    const transport = this.snapshot.reachable
      ? DEVICE_TRANSPORTS.LOCAL
      : DEVICE_TRANSPORTS.UNREACHABLE;
    const id = fortigateIds(this.gladys, this.fortigate.id).device;
    if (this.transports.get(id) === transport) {
      return;
    }
    try {
      await this.gladys.publishTransports([{ external_id: id, transport }]);
      this.transports.set(id, transport);
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /** The status under the integration name. */
  connectionStatus() {
    if (!this.config.target) {
      return {
        connected: false,
        message: this.config.invalidHost ? CONNECTION_TEXT.invalidHost : CONNECTION_TEXT.noHost,
      };
    }
    if (!this.config.token) {
      return { connected: false, message: CONNECTION_TEXT.noToken };
    }
    if (this.config.invalidVdom) {
      return { connected: false, message: CONNECTION_TEXT.invalidVdom };
    }
    if (this.snapshot.error) {
      return { connected: false, message: ERROR_TEXT[this.snapshot.error.kind] };
    }
    if (this.snapshot.reachable) {
      return { connected: true };
    }
    return { connected: false, message: CONNECTION_TEXT.connecting };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  refreshWidgets() {
    for (const key of Object.values(WIDGET_KEYS)) {
      this.gladys.requestWidgetRefresh(key);
    }
  }

  /** Why the FortiGate cannot be read, in the four languages. */
  failure() {
    if (!this.configured()) {
      return this.connectionStatus().message;
    }
    const kind = this.snapshot.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    const detail = this.snapshot.error?.message?.slice(0, 120);
    return inEvery((language) =>
      [pick(ERROR_TEXT[kind], language), detail].filter(Boolean).join('\n'),
    );
  }

  // --- Scene action ------------------------------------------------------------------

  /**
   * Read the FortiGate now, and say who is home among the followed devices.
   * @returns {Promise<{ count: number, names: string }>}
   */
  async presentDevices() {
    if (this.createdDevices(DEVICE_TYPES.CLIENT).length === 0) {
      throw new ActionFailure(ACTION_TEXT.noFollowed);
    }
    if (!this.configured()) {
      throw new ActionFailure(this.failure());
    }
    await this.pollAll();
    if (!this.snapshot.reachable || !this.snapshot.devicesRead) {
      throw new ActionFailure(
        this.snapshot.reachable ? ERROR_TEXT[ERROR_KINDS.PERMISSION] : this.failure(),
      );
    }
    const present = this.createdDevices(DEVICE_TYPES.CLIENT).filter(
      (device) => this.presence.presence(this.macOf(device)) === 1,
    );
    return {
      count: present.length,
      names: present
        .map((device) => device.name)
        .join(', ')
        .slice(0, 500),
    };
  }

  // --- Report ---------------------------------------------------------------------------

  /** "Test the connection": identify the FortiGate again, then read everything. */
  async testConnection() {
    await this.polling?.catch(() => {});
    this.client = null;
    this.retryAfter = 0;
    await this.pollAll();
    if (!this.configured() || !this.snapshot.reachable) {
      throw new ActionFailure(this.failure());
    }
    return inEvery((language) => this.report(language));
  }

  report(language) {
    const text = REPORT_TEXT[language];
    const lines = [text.connected(fortigateName(this.fortigate), this.fortigate.version ?? '?')];
    if (this.snapshot.devicesRead) {
      lines.push(text.devices(this.snapshot.counts.online, this.snapshot.counts.total));
      if (this.legacy) {
        lines.push(text.legacy);
      }
    }
    const followed = this.followedClients();
    if (followed.length > 0) {
      const present = followed.filter((mac) => this.presence.presence(mac) === 1).length;
      lines.push(text.followed(present, followed.length));
    }
    const unavailable = [...this.snapshot.unavailable].filter(
      (path) => !(this.legacy && path === ENDPOINTS.DEVICES),
    );
    if (unavailable.length > 0) {
      lines.push(text.unavailable(unavailable.join(', ')));
    }
    if (this.config.target.protocol === 'http:') {
      lines.push(text.plainHint);
    }
    return lines.join('\n').slice(0, 2000);
  }
}
