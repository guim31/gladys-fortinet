// -----------------------------------------------------------------------------
// The errors of the REST client, sorted into a few kinds the rest of the code
// (and the user) can act on. A message never carries the API token: the
// client builds it from a status, an error code or the `http_status` of the
// FortiOS answer.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address and port (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // HTTPS answers, but its certificate does not verify.
  TLS: 'tls',
  // Something answers, but not the FortiOS REST API (another web server, a
  // redirection to the login page, plain HTTP on the HTTPS port).
  NO_API: 'no_api',
  // FortiOS refused the token (unknown, revoked, or the address of Gladys is
  // not among the trusted hosts of the REST API administrator).
  AUTH: 'auth',
  // The token is valid, but its access profile lacks a permission.
  PERMISSION: 'permission',
  // The endpoint (or the VDOM) does not exist on this FortiGate.
  NOT_FOUND: 'not_found',
  // Any other refusal or unexpected answer.
  PROTOCOL: 'protocol',
});

export class FortiosError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log: never the token
   * @param {object} [details] { status }
   */
  constructor(kind, message, { status = null } = {}) {
    super(message);
    this.name = 'FortiosError';
    this.kind = kind;
    this.status = status;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
]);

// OpenSSL verification failures: the peer speaks TLS, its certificate is not trusted.
const CERTIFICATE_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_GET_ISSUER_CERT',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/**
 * Turn a socket or TLS error into a FortiosError.
 * @param {Error & { code?: string }} err
 */
export function networkError(err) {
  if (err instanceof FortiosError) {
    return err;
  }
  const code = err?.code ?? '';
  if (CERTIFICATE_CODES.has(code)) {
    return new FortiosError(ERROR_KINDS.TLS, `certificate not trusted (${code})`);
  }
  if (UNREACHABLE_CODES.has(code)) {
    return new FortiosError(ERROR_KINDS.UNREACHABLE, `no answer (${code})`);
  }
  // HTTPS on a plain port, or the reverse: nothing usable there.
  if (/^ERR_SSL_|^EPROTO$/.test(code) || /handshake|ssl|tls/i.test(err?.message ?? '')) {
    return new FortiosError(ERROR_KINDS.NO_API, `TLS handshake failed (${code})`);
  }
  return new FortiosError(ERROR_KINDS.UNREACHABLE, code || err?.message || 'connection failed');
}

/**
 * Sort an HTTP status of the REST API that is not a success. FortiOS
 * documents: 400 bad request, 401 not authorized (no valid token, or a host
 * outside the trusted hosts), 403 forbidden (access profile), 404 not found
 * (endpoint, object or VDOM), 405 method not allowed, 424 failed dependency,
 * 429 too many requests, 500 internal error.
 * @param {number} status
 */
export function kindOfStatus(status) {
  if (status === 401) {
    return ERROR_KINDS.AUTH;
  }
  if (status === 403) {
    return ERROR_KINDS.PERMISSION;
  }
  if (status === 404) {
    return ERROR_KINDS.NOT_FOUND;
  }
  return ERROR_KINDS.PROTOCOL;
}
