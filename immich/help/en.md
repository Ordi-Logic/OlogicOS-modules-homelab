## What this module is for
**Immich** monitors your photo library: statistics, albums, users, external libraries and processing queues.

## Getting started
1. In Immich, create an API key (an administrator one to see global statistics).
2. Add an instance with the URL and key, then **Test connection**.

## Features
### Overview
Photos, videos, space used, disk and per-user quotas.

### Albums
Create and delete albums (photos are kept).

### Users
Create an account (password of at least 8 characters) or delete it; data is purged after Immich's retention delay.

### Libraries
Scan or remove an external library (source files are untouched).

### Jobs
Thumbnails, metadata, video conversion, faces, duplicates…: start, pause, resume, empty the queue or clear failures.

### Widget
Photos, videos, storage and jobs; aggregate view of several servers.

## Configuration
| Field | Purpose |
| --- | --- |
| Immich URL, API key | Access to the server. |
| Ignore TLS certificate errors | Enabled by default. |
| Polling interval (s) | 30 by default. |
| Storage alert threshold (%) | 90 by default. |

## Troubleshooting
- **Statistics unavailable**: the key must belong to an administrator.
- **Enter the API key**: required after a URL change.
- **Request refused**: check the key's permissions.
