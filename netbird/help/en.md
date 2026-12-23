## What this module is for
**NetBird** deploys, configures and monitors your WireGuard mesh VPN, and links satellite sites to OlogicOS.

## Getting started
- **Existing server** (self-hosted or Cloud): give the URL (empty = NetBird Cloud) and an access token (Users → personal or service account token).
- **To be deployed**: choose a declared machine (Linux SSH or Docker host), save, then deploy from the **Server** tab. A public domain must point to it; ports 443 and 80 TCP, 3478 UDP.

## Features
### Peers, Access, Networks, DNS
Peers (approval, SSH, expiration), groups, setup keys, access policies, posture checks, networks, resources, routing peers and nameservers. A warning flags the open “All ↔ All” policy.

### Enroll
Declared Linux host, Docker host, Windows (WinRM) or a command to copy (single-use key valid 24 h).

### Satellites
Prepares groups and policy so a site can reach OlogicOS, or creates a gateway to a site's LAN.

### Users, Audit, Server
Accounts, invites, tokens (shown only once), audit log; deploy, upgrade, back up and read the server logs.

### Widget
Online peers, routing peers and pending peers.

## Configuration
| Field | Purpose |
| --- | --- |
| Name, Server | Existing or to be deployed. |
| Server URL, Access token | API access. |
| Token expiry | Lets you be warned in time. |
| Host type, Host | Deployment target. |
| Watched peers | Peers or groups (commas, `*` = all). |

## Troubleshooting
| Message | What to do |
| --- | --- |
| The server does not respond | Check the domain and ports. |
| Root or sudo required | Use an account with passwordless sudo. |
| Docker or Compose missing | Install it on the machine. |
| Port already in use | Free 80, 443 or 3478. |
| An installation already exists | Attach it as an existing server. |
