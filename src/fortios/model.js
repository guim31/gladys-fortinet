// -----------------------------------------------------------------------------
// Readers of the REST API envelopes, tolerant of what varies between FortiOS
// 6.x and 7.x and between models: a field missing or of another type becomes
// null, never an exception.
//
//   - GET /monitor/system/status: `serial` and `version` ("v7.2.8") in the
//     envelope, `results` { model_name, model_number, model, hostname };
//   - GET /monitor/system/resource/usage: `results` { cpu: [{ current }],
//     mem: [{ current }], session: [{ current }], … }, `current` being the
//     last value (a percentage for cpu and mem, a count for session);
//   - GET /monitor/user/device/query (6.4+, 7.x): `results` [{ mac,
//     master_mac, ipv4_address, hostname, detected_interface, is_online,
//     last_seen (Unix time, seconds), is_detected_interface_role_wan… }];
//   - GET /monitor/user/device/select (6.0, 6.2): `results` [{ mac,
//     ipv4_address, host_name or hostname, detected_interface (or
//     interface), last_seen (seconds ago) }], without `is_online`. The Home
//     Assistant integration counted such a device online when last seen less
//     than 180 seconds ago: the same rule here.
// -----------------------------------------------------------------------------

const MAC_PATTERN =
  /^([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})[:-]?([0-9a-f]{2})$/i;

// FortiOS 6.x `last_seen` is an age; past this age the device is offline.
export const LEGACY_ONLINE_SECONDS = 180;

// Below this, a `last_seen` is an age in seconds, above it a Unix time.
const UNIX_TIME_FLOOR = 1_000_000_000;

/** "aa:bb:cc:dd:ee:ff", "AA-BB-…", "aabb.ccdd.eeff"… → "AA:BB:CC:DD:EE:FF", or null. */
export function normalizeMac(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const match = raw.trim().replace(/\./g, '').match(MAC_PATTERN);
  if (!match) {
    return null;
  }
  const mac = match.slice(1).join(':').toUpperCase();
  if (mac === '00:00:00:00:00:00' || mac === 'FF:FF:FF:FF:FF:FF') {
    return null;
  }
  return mac;
}

const text = (value) => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
};

export function number(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

const object = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/** "v7.2.8" → "7.2.8", with the build when known: "7.2.8 build1639". */
export function parseVersion(version, build) {
  const raw = text(version)?.replace(/^v/i, '') ?? null;
  if (!raw) {
    return null;
  }
  const b = number(build);
  return b === null ? raw : `${raw} build${b}`;
}

/** The major version, 6 or 7 (null when unknown). */
export function majorVersion(version) {
  const match = text(version)?.match(/^v?(\d+)\./i);
  return match ? Number(match[1]) : null;
}

/** GET /monitor/system/status */
export function parseStatus(envelope) {
  const source = object(envelope);
  const results = object(source.results);
  const modelName = text(results.model_name);
  const modelNumber = text(results.model_number);
  return {
    serial: text(source.serial),
    version: parseVersion(source.version, source.build),
    major: majorVersion(source.version),
    model:
      modelName && modelNumber ? `${modelName} ${modelNumber}` : (text(results.model) ?? modelName),
    hostname: text(results.hostname),
  };
}

const current = (series) => {
  const first = Array.isArray(series) ? series[0] : series;
  return number(object(first).current);
};

/** GET /monitor/system/resource/usage */
export function parseResources(envelope) {
  const results = object(object(envelope).results);
  const percent = (value) =>
    value === null ? null : Math.max(0, Math.min(100, Math.round(value)));
  const sessions = current(results.session);
  return {
    cpu: percent(current(results.cpu)),
    memory: percent(current(results.mem)),
    sessions: sessions === null ? null : Math.max(0, Math.round(sessions)),
  };
}

/**
 * GET /monitor/user/device/query or /select: the network clients by MAC.
 * Entries of one device (several MACs merged under a `master_mac`) count
 * as one; a client seen on the WAN side is not a client of the LAN.
 * @param {object} envelope
 * @param {number} nowMs the time of the reading (for the 6.x ages)
 * @returns {Map<string, { mac, ip, hostName, interface, online, lastSeenMs, vendor, os }>}
 */
export function parseDevices(envelope, nowMs) {
  const results = Array.isArray(object(envelope).results) ? envelope.results : [];
  const clients = new Map();
  for (const item of results) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const mac = normalizeMac(item.master_mac) ?? normalizeMac(item.mac);
    if (!mac || item.is_detected_interface_role_wan === true) {
      continue;
    }
    const lastSeenRaw = number(item.last_seen);
    let lastSeenMs = null;
    let age = null;
    const hasOnlineFlag = typeof item.is_online === 'boolean';
    if (lastSeenRaw !== null && lastSeenRaw >= 0) {
      if (lastSeenRaw >= UNIX_TIME_FLOOR) {
        lastSeenMs = lastSeenRaw * 1000;
      } else if (hasOnlineFlag) {
        // 7.x gives a Unix time: anything smaller means "never", not an age.
        lastSeenMs = null;
      } else {
        age = lastSeenRaw;
        lastSeenMs = nowMs - lastSeenRaw * 1000;
      }
    }
    const online = hasOnlineFlag
      ? item.is_online
      : age !== null
        ? age < LEGACY_ONLINE_SECONDS
        : false;
    const client = {
      mac,
      ip: text(item.ipv4_address) ?? text(item.ip) ?? text(item.ipv6_address),
      hostName: text(item.hostname) ?? text(item.host_name),
      interface: text(item.detected_interface) ?? text(item.interface),
      online,
      lastSeenMs,
      vendor: text(item.hardware_vendor),
      os: text(item.os_name),
    };
    const known = clients.get(mac);
    if (!known) {
      clients.set(mac, client);
      continue;
    }
    // Another MAC of the same device: online when one of them is, and the
    // addresses of the online one win over those of an offline one.
    const fresher = client.online && !known.online;
    for (const key of ['ip', 'hostName', 'interface', 'vendor', 'os']) {
      if (client[key] !== null && (fresher || known[key] === null)) {
        known[key] = client[key];
      }
    }
    known.online ||= client.online;
    if (client.lastSeenMs !== null && (known.lastSeenMs ?? 0) < client.lastSeenMs) {
      known.lastSeenMs = client.lastSeenMs;
    }
  }
  return clients;
}
