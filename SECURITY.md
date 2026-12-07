# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration holds:

- the API token of a FortiOS REST API administrator, stored by Gladys in the
  configuration of the integration (a `secret` field), sent only to the
  FortiGate, in the `Authorization: Bearer` header, and never logged. Give it
  a read-only access profile and restrict its trusted hosts to Gladys;
- under `/data`, a single file (`fortinet-state.json`) with the MAC addresses
  already seen on the network and when, so that "Unknown device connected"
  does not fire again after a restart.

Network: HTTPS GET requests to the address of the FortiGate typed in the
configuration, nothing else (no cloud, no other host). Accepting a
self-signed certificate is an option, off by default; plain HTTP is possible
when typed explicitly, and the connection test then warns that the token
travels unencrypted.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and FortiOS and the FortiGate the integration talks to.
