## What this module is for
**Plex Media Server** monitors your servers: live playback, transcoding, libraries, history and maintenance.

## Getting started
1. Get your `X-Plex-Token`.
2. Add an instance with the URL and token, then **Test connection**.

## Features
### Now playing
User, device, progress, streaming mode and transcode speed. **Stop stream** with a message shown to the client.

### Libraries & recently added
Content of each library, last scan, **Scan** a library or **Scan all**, recent additions.

### History & bandwidth
CPU, memory, bandwidth (local/remote), stream and transcode charts.

### Maintenance & tools
Optimize the database (may slow the server for a few minutes), empty a library's trash, Plex scheduled tasks.

### Widget
Current streams and streaming mode.

## Configuration
| Field | Purpose |
| --- | --- |
| Base URL | E.g. `http://192.168.10.60:32400`. |
| X-Plex-Token | Access to the server. |
| Ignore certificate errors | Enabled by default. |
| Polling interval (s) | 15 by default. |
| Alert at N transcodes | 3 by default. |

## Troubleshooting
- **Empty trash** removes from the index items whose files are missing: check first that your disks are mounted.
- **Enter the token**: required after a URL change.
- **Instance disabled**: re-enable it in “Modules & instances”.
