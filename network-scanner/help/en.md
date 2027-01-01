## What this module is for
**Network discovery & port scanner** inventories a segment's hosts, identifies services and reports changes (new host, open port, risky port).

## Getting started
1. Add one instance per segment with its IP ranges.
2. **Test range**, save, then **Scan now**.

Only scan networks you are allowed to test; public ranges are refused.

## Features
### Host inventory
Filters (online, untrusted, risky ports), host detail: MAC and vendor, DHCP lease, history, custom name, notes, **Mark as trusted**.

### "Monitored host offline" alert
Tick **Watch** on a host's sheet, then **Save**: only watched hosts raise this alert. No host is watched by default. The change log records every disappearance. Alerts already open must be closed by hand.

### Wake-on-LAN
**Wake** button on a host's detail, or in the list for an offline host (MAC known). Wake-on-LAN must be enabled in the BIOS and on the network card, and the packet must reach the local network: with Docker on a bridge network, use `network_mode: host` or a satellite on that network.

### Ports & services, By detected services
Open port matrix; recognized services can be configured as a module instance or ignored.

Raw printing ports (9100 to 9107) are only reported as open: nothing is sent to them, because a printer would print the request. These ports therefore get no web link and no service identification (for example Node exporter).

### Change log
Hosts appearing or gone, ports opened or closed, services changed.

### Ad-hoc scan
One private target, with no instance created and nothing stored.

### Widget
Online hosts, open ports and alerts.

Other widget model, **Network changes** (pick it in the “Model” list, when adding or from the gear): the latest changes of one network (devices appearing or leaving, ports opening or closing), refreshed after each scan.

## Configuration
| Field | Purpose |
| --- | --- |
| IP ranges, IPs to exclude | CIDR, start-end or IP; /16 at most. |
| Scan engine | Native TCP, or nmap if installed. |
| Port profile | Quick homelab, Top 100, 1-1024 or custom (2000 ports max). |
| Concurrency, Probe timeout | 50 and 800 ms. |
| Alerts (host, port, risky port) | Enabled by default. |
| Missed scans before “offline” | 2. |
| Scan interval (s) | 900. |

## Troubleshooting
- **MAC not visible**: the host is on another segment (VLAN, router, bridged container) or did not answer ARP.
- **No UDP**: the native engine does not scan it.
- **nmap unavailable**: install it or choose the native engine.
- **A scan is already running**: wait for it to finish.
