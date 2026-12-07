# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-07

### Added

- Presence of the network devices seen by a Fortinet FortiGate (FortiOS 6.x and
  7.x, official REST API, read only): one presence sensor per device chosen in
  the Discovery tab, with its IP address, interface and last time seen, and a
  departure delay.
- The FortiGate as a device: CPU and memory usage, active sessions, FortiOS
  version.
- Scene triggers "Unknown device connected", "FortiGate unreachable" and
  "FortiGate reachable again"; scene action "Who is home (FortiGate)".
- Dashboard widgets "FortiGate" and "Devices at home".
- "Test the connection" action, configuration and documentation in English,
  French, German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-fortinet/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-fortinet/releases/tag/v1.0.0
