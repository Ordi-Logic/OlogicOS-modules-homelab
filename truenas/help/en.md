## What this module is for
**TrueNAS** monitors and administers your TrueNAS SCALE or CORE servers: ZFS pools, datasets, disks, snapshots, services and alerts.

## Getting started
1. In TrueNAS, create an API key.
2. Add an instance with the URL (preferably HTTPS) and key, then **Test connection**.

## Features
### ZFS Pools & Datasets
State, capacity, fragmentation, topology, usage history, start or stop a scrub; datasets with quota and compression, snapshot creation.

### Disks & SMART
Serial number, pool, temperature and SMART state.

### Snapshots & Replication
Create (recursively if needed) and delete snapshots; run replication and Cloud Sync tasks.

### Shares & Services
Start, stop, restart services; SMB and NFS share list. Acting on SSH can cut your access.

### Alerts
Dismiss or restore system alerts.

### Widget
Pool health, maximum temperature and alerts.

Other widget model, **Pool trend** (pick it in the “Model” list, when adding or from the gear): each pool usage over 30 days and the fill date estimated from a linear trend. It cannot be estimated with less than 7 days of data, or if usage is not growing.

## Configuration
| Field | Purpose |
| --- | --- |
| Base URL, API key | Access to the server. |
| Ignore certificate errors | Enabled by default. |
| Polling interval (s) | 30 by default. |

Over HTTP the API key travels in clear text: prefer HTTPS.

## Troubleshooting
- **Enter the API key**: required after a URL change.
- **Action forbidden on this service**: the module protects that service.
- **Degraded pool**: check the Disks & SMART tab.

### System power off (MCP)
The `truenas_shutdown_system` tool powers the server off (human approval). The API key must be allowed to do it.
