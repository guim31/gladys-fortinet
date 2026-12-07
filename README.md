# Fortinet FortiGate for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that reads a **Fortinet FortiGate** firewall through the official FortiOS REST
API, over your local network:

- **presence** of the devices you choose from the device inventory of the
  FortiGate (one presence sensor per device, with its IP address, interface
  and last time seen, and a departure delay against phones that doze off the
  Wi-Fi);
- the **FortiGate** itself: CPU and memory usage, active sessions, FortiOS
  version;
- **scene triggers**: unknown device connected, FortiGate unreachable,
  FortiGate reachable again; a **scene action** "Who is home (FortiGate)";
- two **dashboard widgets**: the FortiGate, and the devices at home.

Read only: the integration only sends GET requests, with the token of a REST
API administrator whose access profile is read-only. FortiOS 6.x
(`monitor/user/device/select`) and 7.x (`monitor/user/device/query`) are both
supported.

> **Developed without the hardware: feedback welcome.** It was built and
> tested against a fake FortiGate that follows the documented answers of the
> FortiOS REST API, not against a real one. Please report what you see in the
> [issues](https://github.com/guim31/gladys-fortinet/issues) or on the
> [Gladys forum](https://community.gladysassistant.com).

## Requirements

- Gladys Assistant 5.1.0 or later.
- A FortiGate under FortiOS 6.x or 7.x, reachable from Gladys on its HTTPS
  admin port, with device detection on its LAN interfaces.
- A REST API administrator (System → Administrators → REST API Admin) with a
  read-only access profile (at least System and User & Device) and the
  address of Gladys in its trusted hosts.

## Installation

In Gladys: **Integrations → Install from GitHub**, with the address of this
repository: `https://github.com/guim31/gladys-fortinet`. Then fill in the
configuration (address, port, token, certificate, VDOM) and click **Test the
connection**. The full documentation is in [docs/en.md](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)).

## Limits

- Presence depends on FortiOS device detection; FortiOS 6.0 and 6.2 have no
  online flag, so a device counts as online when seen less than 3 minutes ago.
- One FortiGate per integration; FortiManager and FortiCloud are not used.
- A phone with a private (random) Wi-Fi address may change MAC address.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the fake Gladys of the SDK and an in-memory FortiGate
(`test/helpers/fakeFortigate.js`, fixtures in `test/fixtures/fortios/`), and
one test runs the HTTPS client against a local server with a self-signed
certificate. Project rules: [CLAUDE.md](CLAUDE.md).

## Credits

- The Home Assistant [`fortios`](https://www.home-assistant.io/integrations/fortios/)
  integration (Apache-2.0), by Kim Frellsen and the Home Assistant
  contributors, for the endpoints and the fields used to tell a device online.
- The FortiOS REST API reference of Fortinet.
- Cover: the Fortinet logo, from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fortinet_logo.svg)
  (public domain as a simple logo; a trademark of Fortinet, Inc.).
- Started from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js).

This integration is not affiliated with Fortinet. Fortinet, FortiGate and
FortiOS are trademarks of Fortinet, Inc.

## License

[Apache-2.0](LICENSE)
