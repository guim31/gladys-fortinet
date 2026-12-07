// -----------------------------------------------------------------------------
// An in-memory FortiGate behind the HTTP seam of the client
// (src/fortios/http.js): the envelope of the REST API, the Bearer token
// check (401), the access profile per endpoint (403), the 404 of an endpoint
// this FortiOS does not have (user/device/query on 6.x) or of an unknown
// VDOM. Its data come from test/fixtures/fortios/ and can be changed by the
// tests (clients joining and leaving, load).
// -----------------------------------------------------------------------------

import { readFileSync } from 'node:fs';

const API = '/api/v2';
const HTML_401 = '<html><body><h1>401 Unauthorized</h1></body></html>';
const LOGIN_PAGE = '<!DOCTYPE html><html><head><title>FortiGate</title></head></html>';

export const VALID_TOKEN = 'fake-token-0123456789abcdefghijkl';

export function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(`../fixtures/fortios/${name}.json`, import.meta.url)));
}

const json = (status, body) => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const failure = (status, path) =>
  json(status, { http_method: 'GET', status: 'error', http_status: status, path });

export class FakeFortigate {
  /**
   * @param {object} [options]
   * @param {string} [options.fixture] a file of test/fixtures/fortios
   * @param {Record<string, { denied?: string[] }>} [options.tokens] by API token
   * @param {string[]} [options.vdoms]
   */
  constructor({ fixture = 'fortios-7.2', tokens = { [VALID_TOKEN]: {} }, vdoms = ['root'] } = {}) {
    this.data = loadFixture(fixture);
    this.tokens = tokens;
    this.vdoms = vdoms;
    this.offline = false;
    // 'api' (the REST API answers), 'login' (another page answers 200).
    this.mode = 'api';
    /** Every request received: { method, path, query, authorization }. */
    this.requests = [];
    this.authFailures = 0;
  }

  goOffline() {
    this.offline = true;
  }

  goOnline() {
    this.offline = false;
  }

  get inventoryPath() {
    return '/monitor/user/device/query' in this.data
      ? '/monitor/user/device/query'
      : '/monitor/user/device/select';
  }

  get inventory() {
    return this.data[this.inventoryPath].results;
  }

  setUsage({ cpu, mem, session }) {
    const results = this.data['/monitor/system/resource/usage'].results;
    if (cpu !== undefined) results.cpu[0].current = cpu;
    if (mem !== undefined) results.mem[0].current = mem;
    if (session !== undefined) results.session[0].current = session;
  }

  /** A client comes online (or a new one appears). */
  join(mac, { ip = '192.0.2.77', hostname = null, interfaceName = 'internal' } = {}) {
    const lower = mac.toLowerCase();
    const legacy = this.inventoryPath.endsWith('select');
    let entry = this.inventory.find((item) => item.mac === lower);
    if (!entry) {
      entry = { mac: lower, ipv4_address: ip, detected_interface: interfaceName };
      if (hostname) entry[legacy ? 'host_name' : 'hostname'] = hostname;
      if (!legacy) {
        entry.master_mac = lower;
        entry.is_master_device = true;
        entry.is_detected_interface_role_wan = false;
      }
      this.inventory.push(entry);
    }
    if (legacy) {
      entry.last_seen = 10;
    } else {
      entry.is_online = true;
    }
  }

  /** A client goes offline (it stays in the inventory). */
  leave(mac) {
    const lower = mac.toLowerCase();
    for (const entry of this.inventory) {
      if (entry.mac === lower || entry.master_mac === lower) {
        if (this.inventoryPath.endsWith('select')) {
          entry.last_seen = 600;
        } else {
          entry.is_online = false;
        }
      }
    }
  }

  /** The HTTP seam: same signature as src/fortios/http.js. */
  request = async (url, { method = 'GET', headers = {} } = {}) => {
    if (this.offline) {
      const error = new Error('connect ECONNREFUSED');
      error.code = 'ECONNREFUSED';
      throw error;
    }
    const target = new URL(url);
    const path = target.pathname.startsWith(API) ? target.pathname.slice(API.length) : null;
    const authorization = headers.authorization;
    this.requests.push({
      method,
      path: path ?? target.pathname,
      query: Object.fromEntries(target.searchParams),
      authorization,
    });
    if (this.mode === 'login') {
      return { status: 200, headers: { 'content-type': 'text/html' }, body: LOGIN_PAGE };
    }
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    const account = this.tokens[token];
    if (!account) {
      this.authFailures += 1;
      return { status: 401, headers: { 'content-type': 'text/html' }, body: HTML_401 };
    }
    if (method !== 'GET') {
      return failure(405, path);
    }
    const vdom = target.searchParams.get('vdom');
    if (vdom && !this.vdoms.includes(vdom)) {
      return failure(404, path);
    }
    if (account.denied?.includes(path)) {
      return failure(403, path);
    }
    if (path === null || !(path in this.data)) {
      return failure(404, path);
    }
    const envelope = structuredClone(this.data[path]);
    if (vdom) {
      envelope.vdom = vdom;
    }
    return json(200, envelope);
  };
}

/** Several FortiGates by host: the seam answers ECONNREFUSED for any other host. */
export function createNetwork(fortigates) {
  return {
    request: async (url, options) => {
      const fortigate = fortigates[new URL(url).hostname];
      if (!fortigate) {
        const error = new Error('connect ECONNREFUSED');
        error.code = 'ECONNREFUSED';
        throw error;
      }
      return fortigate.request(url, options);
    },
  };
}
