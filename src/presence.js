// -----------------------------------------------------------------------------
// Presence of the followed network clients, from one reading of the device
// inventory of the FortiGate.
//
// A client is *seen* when FortiOS says it is online (`is_online` in 7.x, a
// `last_seen` younger than 3 minutes in 6.x). A seen client is present at
// once; a client no longer seen becomes away only once the departure delay
// has passed since it was last seen: a phone asleep drops off the Wi-Fi for
// a few minutes without leaving home.
//
// When the FortiGate cannot be read, nothing changes: an outage of the
// firewall never sends the whole household away.
// (Adapted from guim31/gladys-pfsense.)
// -----------------------------------------------------------------------------

export class PresenceTracker {
  /**
   * @param {object} options
   * @param {number} options.awayDelayMs
   * @param {() => number} options.now
   */
  constructor({ awayDelayMs, now }) {
    this.awayDelayMs = awayDelayMs;
    this.now = now;
    this.startedAt = now();
    /** @type {Map<string, { present: 0|1|null, lastSeen: number|null, since: number|null }>} */
    this.records = new Map();
  }

  record(mac) {
    let record = this.records.get(mac);
    if (!record) {
      record = { present: null, lastSeen: null, since: null };
      this.records.set(mac, record);
    }
    return record;
  }

  /**
   * Apply one successful reading to the followed clients.
   * @param {string[]} followed MAC addresses of the clients added to Gladys
   * @param {Map<string, { online: boolean }>} clients parseDevices()
   * @returns {string[]} the MAC addresses whose presence changed
   */
  update(followed, clients) {
    const now = this.now();
    const changed = [];
    for (const mac of followed) {
      const record = this.record(mac);
      const before = record.present;
      if (clients.get(mac)?.online) {
        record.lastSeen = now;
        record.present = 1;
      } else {
        // Never seen since the start: the delay counts from the start.
        const lastSeen = record.lastSeen ?? this.startedAt;
        if (record.present !== 0 && now - lastSeen >= this.awayDelayMs) {
          record.present = 0;
        }
      }
      if (record.present !== before) {
        record.since = now;
        changed.push(mac);
      }
    }
    return changed;
  }

  /** 1, 0, or null while unknown (not seen since the start, delay not over). */
  presence(mac) {
    return this.records.get(mac)?.present ?? null;
  }

  get(mac) {
    return this.records.get(mac) ?? null;
  }
}
