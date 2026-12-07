// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Reading intervals offered in the configuration, in seconds.
export const POLL_INTERVALS = ['10', '15', '30', '60'];

export const MAX_AWAY_DELAY_MINUTES = 60;
export const DEFAULT_PORT = 443;

export const DEFAULT_CONFIG = {
  host: '',
  port: DEFAULT_PORT,
  api_token: '',
  allow_self_signed: false,
  vdom: '',
  poll_interval: '30',
  away_delay: 5,
  language: 'fr',
};

/**
 * Parse the address typed by the user: a bare address (`192.0.2.1`,
 * `fw.example.lan`), or a URL of the admin interface
 * (`https://192.0.2.1:8443/`), whose port then wins over the port field.
 * HTTPS unless `http://` is typed. The path is dropped: the REST API always
 * lives under `/api/v2`.
 * @param {unknown} raw
 * @param {number} port the port field
 * @returns {{ protocol: 'https:'|'http:', host: string, port: number|null }|null} null when unusable
 */
export function parseTarget(raw, port = DEFAULT_PORT) {
  if (typeof raw !== 'string') {
    return null;
  }
  const typed = raw.trim();
  if (!typed) {
    return null;
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed);
  let url;
  try {
    url = new URL(hasScheme ? typed : `https://${typed}`);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol)) {
    return null;
  }
  // Credentials in the address would end up in the logs and the device params.
  if (!url.hostname || url.username || url.password) {
    return null;
  }
  const defaultPort = url.protocol === 'https:' ? 443 : 80;
  // `new URL` drops the default port of the scheme: an explicit ":443" reads as none.
  const explicitPort = url.port ? Number(url.port) : /:\d+(\/|$)/.test(typed) ? defaultPort : null;
  const chosen = explicitPort ?? port;
  return {
    protocol: url.protocol,
    host: url.hostname.replace(/^\[(.*)\]$/, '$1'),
    port: chosen === defaultPort ? null : chosen,
  };
}

/** The address as shown to the user: never anything but scheme, host and port. */
export function displayUrl(target) {
  if (!target) {
    return '';
  }
  const host = target.host.includes(':') ? `[${target.host}]` : target.host;
  return `${target.protocol}//${host}${target.port ? `:${target.port}` : ''}`;
}

const toBoolean = (value, fallback) => {
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  return fallback;
};

/** A number field: a number, a numeric string, or empty (the default). */
const toInteger = (value, fallback, min, max) => {
  const n = typeof value === 'string' ? Number(value.trim().replace(',', '.')) : value;
  if (
    typeof n !== 'number' ||
    !Number.isFinite(n) ||
    (typeof value === 'string' && !value.trim())
  ) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(n)));
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pick = (key, list) => {
    const value = source[key] === undefined || source[key] === null ? '' : String(source[key]);
    return list.includes(value) ? value : DEFAULT_CONFIG[key];
  };

  const port = toInteger(source.port, DEFAULT_PORT, 1, 65_535);
  const typedHost = text('host');
  const target = parseTarget(typedHost, port);
  // A VDOM name: letters, digits, "_", "-", "." (FortiOS allows 31 characters).
  const vdom = text('vdom');

  return {
    target,
    invalidHost: typedHost !== '' && target === null,
    // A token copied from FortiOS may carry spaces around it, never inside.
    token: text('api_token'),
    allowSelfSigned: toBoolean(source.allow_self_signed, DEFAULT_CONFIG.allow_self_signed),
    vdom: /^[\w.-]{1,31}$/.test(vdom) ? vdom : '',
    invalidVdom: vdom !== '' && !/^[\w.-]{1,31}$/.test(vdom),
    pollIntervalMs: Number(pick('poll_interval', POLL_INTERVALS)) * 1000,
    awayDelayMs:
      toInteger(source.away_delay, DEFAULT_CONFIG.away_delay, 0, MAX_AWAY_DELAY_MINUTES) * 60_000,
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
