## What this module is for
**SeaweedFS** monitors and administers a distributed object store (volumes, buckets, S3 identities) and can install it.

## Getting started
- Existing cluster: give the master URL, and if needed the filer and S3 gateway ones.
- New cluster: **Installation** tab (declared Linux machines over SSH, root or sudo).

## Features
### Status
Leader, version, volume servers, usage, filer and S3, with detected issues.

### Volumes
Create a volume, vacuum, view replication and read-only state.

### Buckets and S3 identities
Create or delete (deleting a bucket erases all its content). An identity can be limited to one bucket; write down its keys, the secret is shown once. **Add to the file manager** creates the matching source (an administrator then grants access).

### Installation
Administrators only, including through the AI. Single node or cluster, native (systemd) or Docker. Place the roles: 1, 3 or 5 masters, at least one volume server, filers and S3 gateways. Several filers require an already declared PostgreSQL or MongoDB database. Native binaries are downloaded from GitHub without checksum verification.

### Widget
Health of the cluster(s).

## Configuration
| Field | Purpose |
| --- | --- |
| Master URL, filer URL, S3 endpoint and region | Cluster to monitor. |
| How weed shell runs | `external`, `docker` or `native`; needed for administration actions. |
| SSH target, container name, weed path, sudo | Depending on the mode. |
| Warning and critical thresholds (%) | 80 and 90. |
| Collection interval | `30s`. |

## Troubleshooting
- **Action unavailable**: configure how weed shell runs and the SSH target.
- **Master unreachable**: check the URL and port.
- **Port already used**, **systemd or curl missing**: fix the machine before reinstalling.
- Replication format: 3 digits (other data center, other rack, same rack).
- The “Data as of …” badge means refreshing is failing: the status tab shows the last data received until the service is back.
