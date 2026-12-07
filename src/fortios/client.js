// -----------------------------------------------------------------------------
// The client of the FortiOS REST API (monitor endpoints only): HTTPS GET
// requests under /api/v2, authenticated by the token of a REST API
// administrator in the `Authorization: Bearer` header. Every answer comes in
// the same envelope:
//
//   { "http_method": "GET", "results": …, "vdom": "root", "path": "system",
//     "name": "status", "status": "success", "serial": "FGT60F…",
//     "version": "v7.2.8", "build": 1639 }
//
// and a refusal says so by its HTTP status (401, 403, 404…), with or without
// a JSON body. The client returns the envelope, or throws a FortiosError
// whose message never carries the token.
//
// Read only: the integration never sends anything but GET. The token should
// belong to an administrator whose access profile is read-only.
// -----------------------------------------------------------------------------

import { ERROR_KINDS, FortiosError, kindOfStatus, networkError } from './errors.js';
import { httpRequest } from './http.js';

export const API_PREFIX = '/api/v2';

// Every endpoint the integration calls, and only these.
export const ENDPOINTS = Object.freeze({
  STATUS: '/monitor/system/status',
  RESOURCES: '/monitor/system/resource/usage',
  // The device inventory: `query` since FortiOS 6.4, `select` before (and
  // gone in 7.x).
  DEVICES: '/monitor/user/device/query',
  DEVICES_LEGACY: '/monitor/user/device/select',
});

export class FortiosClient {
  /**
   * @param {object} options
   * @param {{ protocol: string, host: string, port: number|null }} options.target
   * @param {string} options.token
   * @param {string} [options.vdom] empty: the default VDOM of the administrator
   * @param {boolean} [options.insecure] accept a certificate that does not verify
   * @param {Function} [options.request] the HTTP seam (src/fortios/http.js)
   * @param {number} [options.timeoutMs]
   */
  constructor({ target, token, vdom = '', insecure = false, request = httpRequest, timeoutMs }) {
    this.target = target;
    this.token = token;
    this.vdom = vdom;
    this.insecure = insecure;
    this.request = request;
    this.timeoutMs = timeoutMs ?? 10_000;
    const host = target.host.includes(':') ? `[${target.host}]` : target.host;
    this.base = `${target.protocol}//${host}${target.port ? `:${target.port}` : ''}${API_PREFIX}`;
  }

  /**
   * @param {string} path one of ENDPOINTS
   * @param {object} [options] { query, timeoutMs }
   * @returns {Promise<object>} the envelope (`results`, `serial`, `version`…)
   */
  async get(path, { query, timeoutMs } = {}) {
    const url = new URL(`${this.base}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    if (this.vdom) {
      url.searchParams.set('vdom', this.vdom);
    }
    const where = `GET ${path}`;
    let response;
    try {
      response = await this.request(url.href, {
        method: 'GET',
        headers: { authorization: `Bearer ${this.token}` },
        insecure: this.insecure,
        timeoutMs: timeoutMs ?? this.timeoutMs,
      });
    } catch (err) {
      const error = networkError(err);
      error.message = `${where}: ${error.message}`;
      throw error;
    }
    return readEnvelope(response, where);
  }
}

/**
 * The envelope of a REST API answer, or the error it describes.
 * @param {{ status: number, body: string }} response
 * @param {string} where e.g. "GET /monitor/system/status"
 */
export function readEnvelope({ status, body }, where) {
  let envelope;
  try {
    envelope = JSON.parse(body);
  } catch {
    envelope = null;
  }
  const isEnvelope =
    envelope && typeof envelope === 'object' && !Array.isArray(envelope) && 'status' in envelope;

  if (status >= 200 && status < 300) {
    if (!isEnvelope || !('results' in envelope)) {
      // Another web server, or the login page of the admin interface.
      throw new FortiosError(ERROR_KINDS.NO_API, `${where}: not a FortiOS REST API answer`, {
        status,
      });
    }
    if (envelope.status !== 'success') {
      const code = Number(envelope.http_status) || 0;
      throw new FortiosError(
        code ? kindOfStatus(code) : ERROR_KINDS.PROTOCOL,
        `${where}: status ${String(envelope.status).slice(0, 40)}${code ? ` (${code})` : ''}`,
        { status: code || status },
      );
    }
    return envelope;
  }
  if (status >= 300 && status < 400) {
    // Plain HTTP redirected to HTTPS, or to the login page.
    throw new FortiosError(ERROR_KINDS.NO_API, `${where}: redirected (HTTP ${status})`, {
      status,
    });
  }
  const detail =
    isEnvelope && envelope.error !== undefined
      ? ` error ${String(envelope.error).slice(0, 40)}`
      : '';
  throw new FortiosError(kindOfStatus(status), `${where}: HTTP ${status}${detail}`, { status });
}
