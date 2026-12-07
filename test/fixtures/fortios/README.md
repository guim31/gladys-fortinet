# FortiOS fixtures

Answers of the FortiOS REST API, one file per FortiOS line, keyed by endpoint
(the path after `/api/v2`). Each value is the whole envelope FortiOS returns
(`http_method`, `results`, `vdom`, `path`, `name`, `action`, `status`,
`serial`, `version`, `build`).

- `fortios-7.2.json`: a FortiGate 60F under FortiOS 7.2, with the device
  inventory of `monitor/user/device/query` (`is_online`, `master_mac`,
  `last_seen` in Unix time, a second MAC of one device, a WAN-side neighbour).
- `fortios-6.2.json`: a FortiGate 60E under FortiOS 6.2, with the older
  `monitor/user/device/select` (`host_name`, `last_seen` as an age in seconds,
  no `is_online`), and no `query` endpoint.

They follow the field names of the FortiOS REST API reference and of the Home
Assistant `fortios` integration (which reads `master_mac`, `hostname` and
`is_online` in 7.x, `mac` and `last_seen < 180` in 6.x). They were not
captured on a real FortiGate: every address, MAC address, serial number and
host name is invented (192.0.2.0/24, 198.51.100.0/24, 00:00:5E:00:53:xx).
