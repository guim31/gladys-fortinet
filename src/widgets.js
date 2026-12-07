// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`, Gladys 5.1+), read only:
//
//   - `fortigate`: CPU, memory and active sessions of the FortiGate, then
//     (unless hidden by the `show_details` setting) its FortiOS version and
//     how many devices of its inventory are online;
//   - `presence`: the devices followed as presence sensors, present first,
//     with how long the away ones have been gone.
//
// Every figure is sent as a value, not bound to a device feature: the widgets
// work before the devices are added to Gladys. Budget of the core: 8
// components, 2 texts; a status list shows 10 rows.
// (Adapted from guim31/gladys-pfsense.)
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { displayUrl } from './config.js';
import { DEVICE_TYPES, fortigateName } from './devices.js';
import { WIDGET_KEYS } from './hub.js';
import { ERROR_KINDS } from './fortios/errors.js';
import { ERROR_TEXT, pick } from './texts.js';

const MAX_ROWS = 10;

export const TEXT = {
  noHost: {
    en: 'Enter the address of your FortiGate and an API token in the configuration of the integration.',
    fr: "Saisissez l'adresse de votre FortiGate et un jeton d'API dans la configuration de l'intégration.",
    de: 'Gib die Adresse deines FortiGate und ein API-Token in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección de su FortiGate y un token de API en la configuración de la integración.',
  },
  waiting: {
    en: 'Waiting for the first reading of the FortiGate…',
    fr: 'En attente de la première lecture du FortiGate…',
    de: 'Warte auf die erste Abfrage des FortiGate…',
    es: 'Esperando la primera lectura del FortiGate…',
  },
  noClient: {
    en: 'No device followed: add them from the Discovery tab of the integration.',
    fr: "Aucun appareil suivi : ajoutez-les depuis l'onglet Découverte de l'intégration.",
    de: 'Kein Gerät verfolgt: Füge sie im Tab „Entdecken“ der Integration hinzu.',
    es: 'Ningún dispositivo seguido: añádalos desde la pestaña Descubrir de la integración.',
  },
  nobody: {
    en: 'No followed device is present.',
    fr: "Aucun appareil suivi n'est présent.",
    de: 'Kein verfolgtes Gerät ist anwesend.',
    es: 'Ningún dispositivo seguido está presente.',
  },
  more: {
    en: 'more devices',
    fr: 'autres appareils',
    de: 'weitere Geräte',
    es: 'dispositivos más',
  },
  cpu: { en: 'CPU', fr: 'Processeur', de: 'CPU', es: 'Procesador' },
  memory: { en: 'Memory', fr: 'Mémoire', de: 'Speicher', es: 'Memoria' },
  sessions: { en: 'Sessions', fr: 'Sessions', de: 'Sitzungen', es: 'Sesiones' },
  present: { en: 'Present', fr: 'Présents', de: 'Anwesend', es: 'Presentes' },
  version: { en: 'FortiOS', fr: 'FortiOS', de: 'FortiOS', es: 'FortiOS' },
  model: { en: 'Model', fr: 'Modèle', de: 'Modell', es: 'Modelo' },
  online: {
    en: 'Devices online',
    fr: 'Appareils en ligne',
    de: 'Geräte online',
    es: 'Dispositivos en línea',
  },
  unreachable: {
    en: 'Unreachable',
    fr: 'Injoignable',
    de: 'Nicht erreichbar',
    es: 'Inaccesible',
  },
  error: { en: 'Error', fr: 'Erreur', de: 'Fehler', es: 'Error' },
  isPresent: { en: 'Present', fr: 'Présent', de: 'Anwesend', es: 'Presente' },
  isAway: { en: 'Away', fr: 'Absent', de: 'Abwesend', es: 'Ausente' },
  unknown: { en: 'Unknown', fr: 'Inconnu', de: 'Unbekannt', es: 'Desconocido' },
};

// Short time units, for "Away · 2 h".
const UNITS = {
  en: { m: 'min', h: 'h', d: 'd' },
  fr: { m: 'min', h: 'h', d: 'j' },
  de: { m: 'min', h: 'h', d: 'T' },
  es: { m: 'min', h: 'h', d: 'd' },
};

const t = (text, language) => pick(text, language);
export const fit = (text, max) =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

/** "2 h", "3 j 4 h", "12 min". */
export function shortDuration(seconds, language) {
  const units = UNITS[language] ?? UNITS.en;
  const minutes = Math.max(0, Math.floor(seconds / 60));
  if (minutes < 60) {
    return `${minutes} ${units.m}`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} ${units.h}`;
  }
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest ? `${days} ${units.d} ${rest} ${units.h}` : `${days} ${units.d}`;
}

function message(text, language, ttl = 300) {
  return {
    ttl_seconds: ttl,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

const ttlOf = (hub) => Math.max(10, Math.min(3600, Math.round(hub.config.pollIntervalMs / 1000)));

/** The name given in Gladys to the FortiGate device, else the one of FortiOS. */
function nameOf(hub) {
  const device = hub.createdDevices(DEVICE_TYPES.FORTIGATE)[0];
  if (device?.name) {
    return device.name;
  }
  return hub.fortigate
    ? fortigateName(hub.fortigate)
    : displayUrl(hub.config.target) || 'FortiGate';
}

const showDetails = (settings) =>
  settings?.show_details !== false && settings?.show_details !== 'false';

// --- fortigate --------------------------------------------------------------------

async function getFortigate(hub, { settings = {}, language = 'en' }) {
  if (!hub.configured()) {
    return message(TEXT.noHost, language);
  }
  if (hub.snapshot.reachable === null) {
    return message(TEXT.waiting, language, 30);
  }
  if (!hub.snapshot.reachable) {
    const kind = hub.snapshot.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    return {
      ttl_seconds: ttlOf(hub),
      components: [
        { type: 'text', variant: 'body', text: fit(pick(ERROR_TEXT[kind], language), 300) },
        {
          type: 'status',
          items: [
            {
              label: fit(nameOf(hub), 40),
              icon: 'alert-triangle',
              value: t(kind === ERROR_KINDS.UNREACHABLE ? TEXT.unreachable : TEXT.error, language),
              color: WIDGET_COLORS.DANGER,
            },
          ],
        },
      ],
    };
  }

  const resources = hub.snapshot.resources ?? {};
  const level = (value) =>
    value === null || value === undefined
      ? WIDGET_COLORS.NEUTRAL
      : value >= 90
        ? WIDGET_COLORS.DANGER
        : value >= 75
          ? WIDGET_COLORS.WARNING
          : WIDGET_COLORS.SUCCESS;
  const components = [
    {
      type: 'value',
      value: resources.cpu ?? '–',
      unit: '%',
      label: t(TEXT.cpu, language),
      icon: 'cpu',
      color: level(resources.cpu),
    },
    {
      type: 'value',
      value: resources.memory ?? '–',
      unit: '%',
      label: t(TEXT.memory, language),
      icon: 'database',
      color: level(resources.memory),
    },
    {
      type: 'value',
      value: resources.sessions ?? '–',
      label: t(TEXT.sessions, language),
      icon: 'activity',
      color: WIDGET_COLORS.INFO,
    },
  ];
  if (showDetails(settings)) {
    const items = [];
    if (hub.fortigate.version) {
      items.push({
        label: t(TEXT.version, language),
        icon: 'shield',
        value: fit(hub.fortigate.version, 40),
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
    if (hub.fortigate.model) {
      items.push({
        label: t(TEXT.model, language),
        icon: 'server',
        value: fit(hub.fortigate.model, 40),
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
    if (hub.snapshot.devicesRead) {
      items.push({
        label: t(TEXT.online, language),
        icon: 'wifi',
        value: `${hub.snapshot.counts.online} / ${hub.snapshot.counts.total}`,
        color: WIDGET_COLORS.NEUTRAL,
      });
    }
    if (items.length) {
      components.push({ type: 'status', items });
    }
  }
  return { ttl_seconds: ttlOf(hub), components };
}

async function noAction(_hub, { actionKey }) {
  throw new Error(`Unknown action ${actionKey}`);
}

// --- presence ----------------------------------------------------------------------

/** The followed clients, with their Gladys name and their presence. */
export function presenceRows(hub) {
  const now = hub.now();
  return hub
    .createdDevices(DEVICE_TYPES.CLIENT)
    .map((device) => {
      const mac = hub.macOf(device);
      const record = mac ? hub.presence.get(mac) : null;
      return {
        name: device.name || mac || '?',
        present: record?.present ?? null,
        // Away since it was last seen (nothing when never seen since the start).
        since: record?.present === 0 ? (record.lastSeen ?? null) : null,
        now,
      };
    })
    .sort(
      (a, b) =>
        (b.present === 1) - (a.present === 1) ||
        (b.present === 0) - (a.present === 0) ||
        a.name.localeCompare(b.name),
    );
}

async function getPresence(hub, { settings = {}, language = 'en' }) {
  if (!hub.configured()) {
    return message(TEXT.noHost, language);
  }
  const all = presenceRows(hub);
  if (all.length === 0) {
    return message(TEXT.noClient, language);
  }
  const rows = settings.show === 'present' ? all.filter((row) => row.present === 1) : all;
  const presentCount = all.filter((row) => row.present === 1).length;
  const components = [
    {
      type: 'value',
      value: presentCount,
      unit: `/ ${all.length}`.slice(0, 6),
      label: t(TEXT.present, language),
      icon: 'users',
      color: presentCount ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    },
  ];
  if (hub.snapshot.reachable === false) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(`${t(TEXT.unreachable, language)} · ${nameOf(hub)}`, 80),
    });
  }
  if (rows.length === 0) {
    components.push({ type: 'text', variant: 'body', text: t(TEXT.nobody, language) });
    return { ttl_seconds: 60, components };
  }
  components.push({
    type: 'status',
    items: rows.slice(0, MAX_ROWS).map((row) => {
      if (row.present === 1) {
        return {
          label: fit(row.name, 40),
          icon: 'user-check',
          value: t(TEXT.isPresent, language),
          color: WIDGET_COLORS.SUCCESS,
        };
      }
      if (row.present === 0) {
        const ago = row.since ? ` · ${shortDuration((row.now - row.since) / 1000, language)}` : '';
        return {
          label: fit(row.name, 40),
          icon: 'user-x',
          value: fit(`${t(TEXT.isAway, language)}${ago}`, 40),
          color: WIDGET_COLORS.NEUTRAL,
        };
      }
      return {
        label: fit(row.name, 40),
        icon: 'help-circle',
        value: t(TEXT.unknown, language),
        color: WIDGET_COLORS.NEUTRAL,
      };
    }),
  });
  if (rows.length > MAX_ROWS && components.filter((c) => c.type === 'text').length < 2) {
    components.push({
      type: 'text',
      variant: 'caption',
      text: `+${rows.length - MAX_ROWS} ${t(TEXT.more, language)}`,
    });
  }
  return { ttl_seconds: 60, components };
}

export const WIDGETS = {
  [WIDGET_KEYS.FORTIGATE]: { get: getFortigate, action: noAction },
  [WIDGET_KEYS.PRESENCE]: { get: getPresence, action: noAction },
};
