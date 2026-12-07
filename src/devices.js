// -----------------------------------------------------------------------------
// The Gladys devices of the integration (category/type couples of the core
// table, see test/gladys-rules.test.js):
//
//   - the FortiGate: CPU and memory usage, active sessions, FortiOS version;
//   - one device per network client the user adds from the Discovery tab:
//     presence (presence-sensor/binary: 1 present, 0 away once the departure
//     delay has passed), IP address, interface and last seen (texts).
//
// Identities (external ids, permanent):
//   - the FortiGate: its serial number (from the envelope of every answer),
//     never the address typed in the configuration;
//   - a client: its MAC address (the `master_mac` of FortiOS 7.x).
//
// Every device is published with should_poll: false: the integration reads
// the FortiGate on its own timer (src/hub.js). Read only: no feature can be
// controlled.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPES = Object.freeze({
  FORTIGATE: 'fortigate',
  CLIENT: 'client',
});

// Suffixes of the feature external ids: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  CPU: 'cpu_usage',
  MEMORY: 'memory_usage',
  SESSIONS: 'sessions',
  VERSION: 'fortios_version',
  PRESENCE: 'presence',
  IP: 'ip_address',
  INTERFACE: 'interface',
  LAST_SEEN: 'last_seen',
});

// Feature and device names, in the language chosen in the configuration
// (Gladys does not tell a device integration the user's language). Frozen at
// creation in Gladys.
export const NAMES = {
  en: {
    [FEATURE_KEYS.CPU]: 'CPU usage',
    [FEATURE_KEYS.MEMORY]: 'Memory used',
    [FEATURE_KEYS.SESSIONS]: 'Active sessions',
    [FEATURE_KEYS.VERSION]: 'FortiOS version',
    [FEATURE_KEYS.PRESENCE]: 'Presence',
    [FEATURE_KEYS.IP]: 'IP address',
    [FEATURE_KEYS.INTERFACE]: 'Interface',
    [FEATURE_KEYS.LAST_SEEN]: 'Last seen',
    client: (mac) => `Device ${mac}`,
  },
  fr: {
    [FEATURE_KEYS.CPU]: 'Charge du processeur',
    [FEATURE_KEYS.MEMORY]: 'Mémoire utilisée',
    [FEATURE_KEYS.SESSIONS]: 'Sessions actives',
    [FEATURE_KEYS.VERSION]: 'Version de FortiOS',
    [FEATURE_KEYS.PRESENCE]: 'Présence',
    [FEATURE_KEYS.IP]: 'Adresse IP',
    [FEATURE_KEYS.INTERFACE]: 'Interface',
    [FEATURE_KEYS.LAST_SEEN]: 'Vu pour la dernière fois',
    client: (mac) => `Appareil ${mac}`,
  },
  de: {
    [FEATURE_KEYS.CPU]: 'CPU-Auslastung',
    [FEATURE_KEYS.MEMORY]: 'Belegter Speicher',
    [FEATURE_KEYS.SESSIONS]: 'Aktive Sitzungen',
    [FEATURE_KEYS.VERSION]: 'FortiOS-Version',
    [FEATURE_KEYS.PRESENCE]: 'Anwesenheit',
    [FEATURE_KEYS.IP]: 'IP-Adresse',
    [FEATURE_KEYS.INTERFACE]: 'Schnittstelle',
    [FEATURE_KEYS.LAST_SEEN]: 'Zuletzt gesehen',
    client: (mac) => `Gerät ${mac}`,
  },
  es: {
    [FEATURE_KEYS.CPU]: 'Carga del procesador',
    [FEATURE_KEYS.MEMORY]: 'Memoria usada',
    [FEATURE_KEYS.SESSIONS]: 'Sesiones activas',
    [FEATURE_KEYS.VERSION]: 'Versión de FortiOS',
    [FEATURE_KEYS.PRESENCE]: 'Presencia',
    [FEATURE_KEYS.IP]: 'Dirección IP',
    [FEATURE_KEYS.INTERFACE]: 'Interfaz',
    [FEATURE_KEYS.LAST_SEEN]: 'Visto por última vez',
    client: (mac) => `Dispositivo ${mac}`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

// Display bound of the session count: the largest FortiGates hold tens of millions.
export const MAX_SESSIONS = 100_000_000;

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

const textSensor = () =>
  sensor({
    category: DEVICE_FEATURE_CATEGORIES.TEXT,
    type: DEVICE_FEATURE_TYPES.TEXT.TEXT,
    min: 0,
    max: 0,
    keep_history: false,
  });

/** A text usable in an external id: lowercase letters, digits and underscores. */
export function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/** The identifier of a client: its MAC address, lowercase. */
export const clientPlatformId = (mac) => mac.toLowerCase();

export const fortigateIds = (gladys, id) => gladys.externalIds(DEVICE_TYPES.FORTIGATE, id);
export const clientIds = (gladys, mac) =>
  gladys.externalIds(DEVICE_TYPES.CLIENT, clientPlatformId(mac));

/**
 * What kind of device an external id is, and its platform id.
 * @returns {{ type: string, id: string }|null}
 */
export function parseDeviceId(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  for (const type of Object.values(DEVICE_TYPES)) {
    const prefix = gladys.externalIds(type, '').device;
    if (externalId.startsWith(prefix) && externalId.length > prefix.length) {
      return { type, id: externalId.slice(prefix.length) };
    }
  }
  return null;
}

/** The name of the FortiGate device: its host name, else its model. */
export function fortigateName(fortigate) {
  const name = fortigate.hostname ?? fortigate.model ?? 'FortiGate';
  return (/forti/i.test(name) ? name : `FortiGate ${name}`).slice(0, 60);
}

/** The discovery payload of the FortiGate. */
export function buildFortigateDevice(gladys, fortigate, language) {
  const ids = fortigateIds(gladys, fortigate.id);
  const n = names(language);
  const feature = (key, definition) => ({
    ...definition,
    name: n[key],
    external_id: ids.feature(key),
  });
  const percent = (key) =>
    feature(
      key,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
        unit: DEVICE_FEATURE_UNITS.PERCENT,
        min: 0,
        max: 100,
      }),
    );
  return {
    name: fortigateName(fortigate),
    external_id: ids.device,
    model: fortigate.model ?? undefined,
    should_poll: false,
    params: [
      { name: 'FORTIGATE_ADDRESS', value: fortigate.address },
      ...(fortigate.serial ? [{ name: 'SERIAL_NUMBER', value: fortigate.serial }] : []),
    ],
    features: [
      percent(FEATURE_KEYS.CPU),
      percent(FEATURE_KEYS.MEMORY),
      feature(
        FEATURE_KEYS.SESSIONS,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.COUNTER_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.INTEGER,
          min: 0,
          max: MAX_SESSIONS,
        }),
      ),
      feature(FEATURE_KEYS.VERSION, textSensor()),
    ],
  };
}

/** The name proposed for a client: its host name in FortiOS, else its MAC. */
export function clientName(client, language) {
  return client.hostName ?? names(language).client(client.mac);
}

/**
 * The discovery payload of a network client.
 * @param {object} client { mac, ip, hostName, vendor, os }
 */
export function buildClientDevice(gladys, client, language) {
  const ids = clientIds(gladys, client.mac);
  const n = names(language);
  const feature = (key, definition) => ({
    ...definition,
    name: n[key],
    external_id: ids.feature(key),
  });
  return {
    name: clientName(client, language).slice(0, 60),
    external_id: ids.device,
    model: [client.vendor, client.os].filter(Boolean).join(' ').slice(0, 60) || undefined,
    should_poll: false,
    params: [{ name: 'MAC_ADDRESS', value: client.mac }],
    features: [
      feature(
        FEATURE_KEYS.PRESENCE,
        sensor({
          category: DEVICE_FEATURE_CATEGORIES.PRESENCE_SENSOR,
          type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
          min: 0,
          max: 1,
        }),
      ),
      feature(FEATURE_KEYS.IP, textSensor()),
      feature(FEATURE_KEYS.INTERFACE, textSensor()),
      feature(FEATURE_KEYS.LAST_SEEN, textSensor()),
    ],
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
