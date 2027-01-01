## What this module is for
**Proxmox VE** monitors and administers your Proxmox servers and clusters through their REST API: nodes, virtual machines, LXC containers, storage, tasks and updates.

## Getting started
1. In Proxmox, create an API token (`user@realm!token`). Grant it rights: without them (privilege separation), no resource is visible.
   To create, edit or delete machines, the token also needs `VM.Allocate`, `VM.Clone`, `VM.Config.*`, `Datastore.AllocateSpace`, `Datastore.Audit` and `SDN.Use` (the `PVEAdmin` role, for example).
2. Add an instance: host, token ID and secret.
3. **Test connection**: version, nodes and machines are shown.
4. Optional: SSH access, needed only to install updates.

## Features
### Overview
CPU, memory, root disk, load and active alerts (node offline, service down, storage full, quorum lost). The “all instances” view is consolidated.

### Virtual machines & LXC
Search and filters (node, state, tag). **Start**, **Shutdown**, **Reboot**, **Force stop**. A machine's drawer lets you edit its configuration, manage snapshots (create, roll back, delete) and run a backup.

### Create or clone
The **Create or clone** button offers:
- **LXC container**: OS template, storage, size, CPU, memory, bridge, VLAN, DHCP or static address, password and/or SSH keys.
- **Virtual machine**: blank disk, ISO image, guest OS, SeaBIOS or OVMF (UEFI) BIOS, TPM 2.0, QEMU agent. To install Windows without the virtio drivers: disk bus `sata` and card `e1000`.
- **Clone**: a machine or template, as a full or linked clone. For a VM with a cloud-init drive: user, password, SSH keys and IP address, applied when cloning ends. Restarting OlogicOS during the clone cancels that last step: redo it from the machine's drawer.

### Deploy an application in a new LXC
In the **Application catalog**, deploy an application marked **LXC (Proxmox)** (AdGuard, MySQL, PostgreSQL…) and choose the **Proxmox — new LXC** target. OlogicOS creates an unprivileged container (with `nesting`), installs the application (distribution packages, otherwise Docker inside the container) and adds the instance if you ask for it.

You need:
- a Debian or Ubuntu template downloaded on the node;
- a container reachable over SSH from the OlogicOS server;
- a token with `VM.Allocate`, `VM.Audit`, `VM.PowerMgmt`, `Datastore.AllocateSpace`, `Datastore.Audit` and `SDN.Use`.

The `root` password you type is for the Proxmox console; the generated SSH key is stored in your vault (`LXC <VMID> — <name>`). After a failure, **Clean up** destroys the created container and its key.

### Edit
The drawer sections start collapsed: click a title to open it.

A machine's drawer changes name, CPU, memory, automatic start, notes, and:
- **Disks**: **Add disk**, **Grow** (shrinking is impossible), **Detach** (the volume is kept), then **Delete volume** to destroy it. The boot disk cannot be detached.
- **Network cards**: add, edit (the MAC address is kept) or remove.
- **ISO** of a VM: insert or eject.
- **Cloud-init**: settings of the cloud-init drive. They apply at the next boot.

Growing a disk does not grow the partition inside a VM.

### Delete
Administrators only: the machine must be stopped and its name typed. Disks are destroyed, with no way back. Templates cannot be deleted here.

### Storage & tasks
Storage usage and recent tasks with their status.

### Updates
**Check**, view packages and changelog, then **Install** (`apt-get dist-upgrade`). The node is not rebooted automatically.

### Widget
Online nodes, running machines, alerts and updates.

Widget models: when adding to the desktop, the **Model** list offers, besides **Standard**: **Top 10 CPU (VM/CT)**, **Top 10 memory (VM/CT)**, **Storage usage**. The model can be changed later with the widget's gear button (**Widget settings**). The “all instances” view only exists with Standard.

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
| Insufficient rights when creating or editing | Add the privileges listed under **Getting started** to the token. |
| Empty storage, bridge or template lists | The token cannot see them, or no template / ISO has been uploaded to Proxmox. |
| Restart required | Proxmox will apply the setting at the machine's next restart. |
| apt update reported an error | A repository is probably unreachable: check the tasks. |

### Node power off (MCP)
The `proxmox_ve_node_power` tool powers a node off after its guests. The API token needs the `Sys.PowerMgmt` privilege.
