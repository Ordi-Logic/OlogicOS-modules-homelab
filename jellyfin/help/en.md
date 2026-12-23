## What this module is for
**Jellyfin** monitors your servers: live playback, transcoding, libraries and scheduled tasks.

## Getting started
1. In Jellyfin: Dashboard → API Keys, create a key.
2. Add an instance with the URL and key, then **Test connection**.

## Features
### Now playing
User, device, progress and mode (Direct Play, Direct Stream, hardware or CPU transcode). Pause, resume, send a message or stop the stream with a message shown to the client.

### Libraries & recent additions
Movie, series, episode and album counts, virtual folders and latest additions. **Scan libraries** starts the scan.

### Scheduled tasks & maintenance
State and last run of each task; **Run now**.

### Widget
Current streams by mode; aggregate view of several servers.

## Configuration
| Field | Purpose |
| --- | --- |
| Base URL | E.g. `http://192.168.10.62:8096`. |
| API key | Key created in Jellyfin. |
| Ignore certificate errors | Enabled by default. |
| Polling interval (s) | 15 by default. |
| Alert from N transcodes | 3 by default. |

## Troubleshooting
- **Offline**: server stopped or URL unreachable from OlogicOS.
- **Enter the API key**: required after a URL change.
- **Heavy CPU transcoding**: check hardware acceleration in Jellyfin.
