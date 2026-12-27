## What this module is for
**FTP / FTPS server** publishes over FTP (passive mode) folders coming from the File manager, each with its own rights, publicly or protected.

## Getting started
1. In the File manager, allow the source for **File servers**.
2. Add an instance, choose the access and at least one mount.
3. **Check configuration**, then save.
4. Open the control port and passive range (Docker, firewall, NAT).

## Features
### Status
Address, access mode, TLS, passive ports, connections and mounts. **Apply now**, **Regenerate certificate**.

### Activity and Logins
Connections, bytes read and written, failures; login log with the reason for refusals.

### Widget
Connections, volumes and failures.

## Configuration
| Section | Fields |
| --- | --- |
| Server | Port (21), listen address, welcome banner. |
| Access | `guest` (anonymous, read-only by default), `users` (server accounts, 8 characters minimum) or `ologicos` (portal accounts and groups). |
| FTPS encryption | `off`, `optional` or `required`; certificate from the vault or self-signed. |
| Passive mode | Port range (50000-50100), announced address. |
| Limits | Total, per-IP and per-minute connections, idle timeout, maximum file size, allowed and denied IPs. |
| Mounts | Path (empty = root), source, sub-folder, rights, allowed accounts, per-user folder. |

Without FTPS, passwords travel in clear text. The 2FA option skips the second factor: avoid it.

## Troubleshooting
- **Passive address unset**: give the public IP, otherwise the server announces the container's.
- **Port already used** or **refused**: choose another.
- **Source not shareable / read-only**: adjust its rights in the File manager.
- **Account locked**: too many failures, wait.
- The “Data as of …” badge means refreshing is failing: the status tab shows the last data received until the service is back.
