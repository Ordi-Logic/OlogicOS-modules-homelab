## What this module is for
**Cloudflare** manages your DNS zones and records, dynamic DNS, cache, zone security, tunnels and audit log.

## Getting started
1. In Cloudflare, create a scoped token: `Zone:Read` and `DNS:Edit`, plus as needed Cache Purge, Zone Settings:Edit, Analytics:Read and Cloudflare Tunnel:Read.
2. Add an instance with that token and, for tunnels and audit, the account ID.
3. **Test connection**.

## Features
### Zones and DNS records
Zone list (with token expiry). Add, edit, delete records; filter by type or content; TTL `1` = automatic; proxy option (orange cloud).

### Settings & cache
SSL/TLS mode, forced HTTPS, development mode, security level, minimum TLS version, DNSSEC. Purge the whole cache or specific URLs.

### Analytics, Tunnels, Security & audit
DNS queries by type and response code, tunnel state, firewall rules and audit log. The available period depends on your plan.

### DDNS
Detects the public IP, **Check (no changes)** or **Synchronise now**.

### Widget
Zones, records, tunnels and DDNS state.

## Configuration
| Field | Purpose |
| --- | --- |
| Cloudflare API token | API access. |
| Account ID | 32 hexadecimal characters, optional. |
| Polling interval (s) | 300 by default. |
| Enable DDNS | Off by default. |
| Tracked records | Full names separated by commas; they must already exist. |
| Also update AAAA | For IPv6. |

## Troubleshooting
- Timeout (`TIMEOUT`) or connection failure: reads and updates are retried twice automatically; creations and deletions never are (check the result before trying again).
- **Missing account ID**: required for tunnels and audit.
- **Analytics unavailable**: add `Zone → Analytics → Read` to the token.
- **Request limit reached**: increase the polling interval.
- **This type cannot be proxied**: only some types can.
- **Under Attack mode**: set back to “Medium” after the incident.
