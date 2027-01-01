## What this module is for
**Home Assistant** shows and controls your home automation in real time: sensors, plugs, thermostats, covers, cameras, scenes, scripts, updates and backups.

## Getting started
1. In Home Assistant: profile, Security tab, create a **long-lived access token**.
2. Add an instance with the URL and token, then **Test connection**.

## Features
### Dashboard & Energy
Total power, temperature and humidity, quick controls per room, 24 h history and pinned entities.

### Entity explorer
Search and filter by domain and room, attributes and actions. The star **pins** an entity to the widget, with a label and category.

### Scenes & Scripts, Cameras & Security
Run scenes and scripts; watch doors, leaks, smoke and gas; camera thumbnails.

### Updates and System
Install or skip an update (with a backup first), create backups, check configuration, restart, manage automations. A restart is refused if the configuration is invalid.

### Widget
Your pinned entities, power, temperature and updates.

With the viewer role, devices cannot be controlled.

Other widget model, **Camera** (pick it in the “Model” list, when adding or from the gear): one camera picture, refreshed every 10 s (paused while the tab is hidden). Pinned cameras are offered; with no pin, all of them. The choice is remembered on this device.

## Configuration
| Field | Purpose |
| --- | --- |
| Base URL, Token | Access to the server. |
| Ignore certificate errors | Useful for self-signed local networks. |
| Synchronized domains | Only these domains are loaded. |
| Entity filter | `*rack*` or `/regex/` patterns, optional. |
| Maximum entities | 2000; pinned entities are always kept. |

## Troubleshooting
- **Token rejected**: create the token again.
- **Reconnecting…**: the server is unreachable; last known states stay displayed.
- **Entities ignored**: raise the limit or restrict domains.
- **Sync in progress**: wait before pinning.
- **Enter the token**: required after a URL change.
