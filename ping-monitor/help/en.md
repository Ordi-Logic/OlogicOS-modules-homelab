## What this module is for
**Network monitor** measures the availability and latency of HTTP(S), TCP and ICMP (ping) targets.

## Getting started
Add one instance per target: check type, host, and port for a TCP check. The first result arrives within seconds.

## Features
- Target state, uptime, average, 95th percentile and maximum latency.
- Latency chart and **Latest checks**.
- **Check now** runs an immediate test.
- An alert when the target stays down, and the recovery is reported.
- The Co-Pilot can also test any host without creating an instance.

### Widget
Target state; in aggregate view, the number of targets down.

Other widget model, **Availability bands** (pick it in the “Model” list, when adding or from the gear): one band per target, one segment per check. It covers the last 120 checks kept in memory, reset when the server restarts: it is not a fixed duration.

## Configuration
| Field | Purpose |
| --- | --- |
| Check type | `https` (default), `http`, `tcp` or `icmp`. |
| Host or IP address, Port | Target; the port is required for TCP. |
| Path (HTTP) | Page requested, `/` by default. |
| Ignore TLS certificate validity | For a self-signed certificate. |
| Timeout | `5s` by default. |
| Slow threshold (ms) | Beyond it the target is flagged as slow (500). |
| Consecutive failures before "down" | Avoids false alerts (2). |

The check interval (15 s by default) can be adjusted on the instance.

## Troubleshooting
| Message | What to do |
| --- | --- |
| Timed out | Slow target or filtered by a firewall. |
| Connection refused | No service on that port. |
| Ping command unavailable | ICMP is not possible on the server: use TCP or HTTP. |
| Port required | Fill in the port for a TCP check. |
