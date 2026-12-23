## What this module is for
**Proxmox VE** monitors and administers your Proxmox servers and clusters through their REST API: nodes, virtual machines, LXC containers, storage, tasks and updates.

## Getting started
1. In Proxmox, create an API token (`user@realm!token`). Grant it rights: without them (privilege separation), no resource is visible.
2. Add an instance: host, token ID and secret.
3. **Test connection**: version, nodes and machines are shown.
4. Optional: SSH access, needed only to install updates.

## Features
### Overview
CPU, memory, root disk, load and active alerts (node offline, service down, storage full, quorum lost). The “all instances” view is consolidated.

### Virtual machines & LXC
Search and filters (node, state, tag). **Start**, **Shutdown**, **Reboot**, **Force stop**. A machine's drawer lets you edit its configuration, manage snapshots (create, roll back, delete) and run a backup.

### Storage & tasks
Storage usage and recent tasks with their status.

### Updates
**Check**, view packages and changelog, then **Install** (`apt-get dist-upgrade`). The node is not rebooted automatically.

### Widget
Online nodes, running machines, alerts and updates.

## Configuration
| Field | Purpose |
| --- | --- |
| Host, HTTPS port | Port 8006 by default. |
| Token ID and secret | API access. |
| Ignore certificate errors | Enabled by default. |
| Polling interval (s) | 15 by default. |
| Usage alert threshold (%) | 85 by default. |
| SSH user, port, password or key | Node updates; `root` or passwordless sudo. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| No resource visible | Untick “Privilege Separation” or grant rights to the token. |
| Cannot read updates | Add the `Sys.Modify` privilege on `/nodes`. |
| The node's SSH host key changed | Check it is your server, then **Forget the stored host key**. |
| An update is already running | Wait for it to finish. |
| apt update reported an error | A repository is probably unreachable: check the tasks. |
