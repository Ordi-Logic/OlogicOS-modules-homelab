## What this module does
Update a Linux VM or container on Proxmox with a safety net: snapshot before, check after, rollback offered on failure.

## Getting started
1. Declare the cluster in **Proxmox VE** and the machine in the Linux module (SSH access allowed to update).
2. Open **Safe updates** ▸ **Add a machine**, then link the Proxmox guest to the Linux host.
3. If the two names differ, check it really is the same machine before confirming.

## Features
### Update
Choose **Security only** or **All packages**. **Reboot if required** is off by default. Steps:
1. Baseline (services already failed, uptime).
2. Snapshot. If it fails, nothing is installed.
3. Maintenance window on the Linux host (skipped without the Incident center).
4. Installation, then reboot if requested.
5. Health: host reachable and no new failed service.

### On failure
**Roll back to snapshot** (administrators) erases everything written since the snapshot, then starts the guest again if it was running. Nothing is undone automatically.

### After success
The snapshot is kept. Remove it with **Delete snapshot** once satisfied: it uses space.

### Interruption
If OlogicOS restarts during an operation, it becomes **Interrupted** and is not resumed. Check the machine before deciding.

### Widget
Number of prepared machines and last result.

## Troubleshooting
- **The Proxmox task failed**: the guest storage must support snapshots.
- **This host cannot tell security updates apart**: choose “All packages”.
- **Do not use** the machine that hosts OlogicOS.
