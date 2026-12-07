// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys outside the widgets (src/widgets.js):
// connection status, errors, the connection report, the errors of the scene
// action. Four languages, the four of the Gladys interface; German says "du",
// Spanish "usted". test/i18n.test.js checks every table. Product names
// (FortiGate, FortiOS, REST API) stay as is.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './fortios/errors.js';

/**
 * An error shown in red by Gladys, with its message in the four languages
 * (Gladys shows in green what a handler returns, in red what it throws).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the address of your FortiGate and an API token in the configuration.',
    fr: "Saisissez l'adresse de votre FortiGate et un jeton d'API dans la configuration.",
    de: 'Gib die Adresse deines FortiGate und ein API-Token in der Konfiguration ein.',
    es: 'Introduzca la dirección de su FortiGate y un token de API en la configuración.',
  },
  invalidHost: {
    en: 'Address not understood, e.g. 192.168.1.99',
    fr: 'Adresse incomprise, ex. 192.168.1.99',
    de: 'Adresse nicht verstanden, z. B. 192.168.1.99',
    es: 'Dirección no válida, p. ej. 192.168.1.99',
  },
  noToken: {
    en: 'Enter the token of a REST API administrator of the FortiGate.',
    fr: "Saisissez le jeton d'un administrateur REST API du FortiGate.",
    de: 'Gib das Token eines REST-API-Administrators des FortiGate ein.',
    es: 'Introduzca el token de un administrador REST API del FortiGate.',
  },
  invalidVdom: {
    en: 'VDOM name not understood: letters, digits, "-", "_" or "." only.',
    fr: 'Nom de VDOM incompris : lettres, chiffres, « - », « _ » ou « . » seulement.',
    de: 'VDOM-Name nicht verstanden: nur Buchstaben, Ziffern, „-“, „_“ oder „.“.',
    es: 'Nombre de VDOM no válido: solo letras, cifras, «-», «_» o «.».',
  },
  connecting: {
    en: 'Connecting to the FortiGate…',
    fr: 'Connexion au FortiGate…',
    de: 'Verbindung zum FortiGate…',
    es: 'Conectando con el FortiGate…',
  },
};

// One short explanation per error kind (src/fortios/errors.js).
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'the FortiGate does not answer at this address and port',
    fr: 'le FortiGate ne répond pas à cette adresse et ce port',
    de: 'das FortiGate antwortet unter dieser Adresse und diesem Port nicht',
    es: 'el FortiGate no responde en esta dirección y puerto',
  },
  [ERROR_KINDS.TLS]: {
    en: 'certificate refused: tick "Accept a self-signed certificate"',
    fr: 'certificat refusé : cochez « Accepter un certificat auto-signé »',
    de: 'Zertifikat abgelehnt: Aktiviere „Selbstsigniertes Zertifikat akzeptieren“',
    es: 'certificado rechazado: marque «Aceptar un certificado autofirmado»',
  },
  [ERROR_KINDS.NO_API]: {
    en: 'no FortiOS REST API here: check the address and the HTTPS port',
    fr: "pas d'API REST FortiOS ici : vérifiez l'adresse et le port HTTPS",
    de: 'keine FortiOS-REST-API hier: Prüfe die Adresse und den HTTPS-Port',
    es: 'no hay API REST de FortiOS aquí: compruebe la dirección y el puerto HTTPS',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'token refused: check it, and the trusted hosts of the administrator',
    fr: "jeton refusé : vérifiez-le, ainsi que les hôtes de confiance de l'administrateur",
    de: 'Token abgelehnt: Prüfe es und die vertrauenswürdigen Hosts des Administrators',
    es: 'token rechazado: compruébelo, así como los hosts de confianza del administrador',
  },
  [ERROR_KINDS.PERMISSION]: {
    en: 'the access profile of the token lacks a read permission',
    fr: "il manque un droit de lecture au profil d'accès du jeton",
    de: 'dem Zugriffsprofil des Tokens fehlt ein Leserecht',
    es: 'al perfil de acceso del token le falta un permiso de lectura',
  },
  [ERROR_KINDS.NOT_FOUND]: {
    en: 'not found on this FortiGate: check the VDOM name',
    fr: 'introuvable sur ce FortiGate : vérifiez le nom du VDOM',
    de: 'auf diesem FortiGate nicht gefunden: Prüfe den VDOM-Namen',
    es: 'no encontrado en este FortiGate: compruebe el nombre del VDOM',
  },
  [ERROR_KINDS.PROTOCOL]: {
    en: 'unexpected answer from the FortiGate, see the logs',
    fr: 'réponse inattendue du FortiGate, voir les logs',
    de: 'unerwartete Antwort des FortiGate, sieh in den Protokollen nach',
    es: 'respuesta inesperada del FortiGate, consulte los registros',
  },
};

// The "Test the connection" report.
export const REPORT_TEXT = {
  en: {
    connected: (name, version) => `Connected to ${name} (FortiOS ${version}).`,
    devices: (online, total) => `Device inventory: ${online} online out of ${total}.`,
    legacy: 'Device list of FortiOS 6.x (user/device/select).',
    unavailable: (what) => `Not readable with this token: ${what}.`,
    followed: (present, total) => `Followed devices: ${present} present out of ${total}.`,
    plainHint: 'The token travels unencrypted on your network: prefer HTTPS.',
  },
  fr: {
    connected: (name, version) => `Connecté à ${name} (FortiOS ${version}).`,
    devices: (online, total) => `Inventaire des appareils : ${online} en ligne sur ${total}.`,
    legacy: 'Liste des appareils de FortiOS 6.x (user/device/select).',
    unavailable: (what) => `Illisible avec ce jeton : ${what}.`,
    followed: (present, total) => `Appareils suivis : ${present} présents sur ${total}.`,
    plainHint: 'Le jeton circule en clair sur votre réseau : préférez HTTPS.',
  },
  de: {
    connected: (name, version) => `Verbunden mit ${name} (FortiOS ${version}).`,
    devices: (online, total) => `Geräteinventar: ${online} von ${total} online.`,
    legacy: 'Geräteliste von FortiOS 6.x (user/device/select).',
    unavailable: (what) => `Mit diesem Token nicht lesbar: ${what}.`,
    followed: (present, total) => `Verfolgte Geräte: ${present} von ${total} anwesend.`,
    plainHint: 'Das Token wird unverschlüsselt in deinem Netzwerk übertragen: Nutze lieber HTTPS.',
  },
  es: {
    connected: (name, version) => `Conectado a ${name} (FortiOS ${version}).`,
    devices: (online, total) => `Inventario de dispositivos: ${online} en línea de ${total}.`,
    legacy: 'Lista de dispositivos de FortiOS 6.x (user/device/select).',
    unavailable: (what) => `No legible con este token: ${what}.`,
    followed: (present, total) => `Dispositivos seguidos: ${present} presentes de ${total}.`,
    plainHint: 'El token viaja sin cifrar por su red: es preferible HTTPS.',
  },
};

// A command sent to a feature (none can be controlled).
export const READ_ONLY = {
  en: 'Read only: the FortiGate integration controls nothing.',
  fr: "Lecture seule : l'intégration FortiGate ne commande rien.",
  de: 'Nur lesend: Die FortiGate-Integration steuert nichts.',
  es: 'Solo lectura: la integración FortiGate no controla nada.',
};

// Errors of the scene action, shown in Gladys.
export const ACTION_TEXT = {
  noFollowed: {
    en: 'No device followed: add them from the Discovery tab of the integration.',
    fr: "Aucun appareil suivi : ajoutez-les depuis l'onglet Découverte de l'intégration.",
    de: 'Kein Gerät verfolgt: Füge sie im Tab „Entdecken“ der Integration hinzu.',
    es: 'Ningún dispositivo seguido: añádalos desde la pestaña Descubrir de la integración.',
  },
};

export const LANGUAGE_FALLBACK = 'en';
export const LANGS = ['en', 'fr', 'de', 'es'];

export const pick = (text, language) => text?.[language] ?? text?.[LANGUAGE_FALLBACK] ?? '';

/** A four-language object, each built by `fn(language)`. */
export const inEvery = (fn) =>
  Object.fromEntries(LANGS.map((language) => [language, fn(language)]));
