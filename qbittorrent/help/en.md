## What this module is for
**qBittorrent** monitors and drives your qBittorrent clients: speeds, torrents, alternative speed mode, adding and control.

## Getting started
1. Enable qBittorrent's web interface.
2. Add an instance with URL, user and password, then **Test connection**.

## Features
### Torrent list
Search, filters by state, category and tag; progress, speeds, ratio, time left.

### Actions
Resume, pause, delete (with or without files; type `DELETE` to erase files). **Add** a magnet, a URL or `.torrent` files (5 at most, 1 MiB each), with category, tags and folder.

### Details
Ratio, trackers, peers and files.

### Alternative mode (Turtle)
Limits bandwidth in one click.

### Widget
Speeds, Turtle mode, free space and torrents with errors.

Widget models: when adding to the desktop, the **Model** list offers, besides **Standard**: **Active downloads**. The model can be changed later with the widget's gear button (**Widget settings**). The “all instances” view only exists with Standard.

## Configuration
| Field | Purpose |
| --- | --- |
| Base URL, WebUI username and password | Access to the client. |
| Ignore certificate errors | Enabled by default. |
| Polling interval (s) | 10 by default. |
| Alert below N GiB of free space | 20 by default. |

## Troubleshooting
- **IP address banned**: too many failed logins; wait or unban in qBittorrent after fixing the password.
- **Conflict**: the chosen category probably does not exist.
- **Enter the password**: required after a URL or account change.
