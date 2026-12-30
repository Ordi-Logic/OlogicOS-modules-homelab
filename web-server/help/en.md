## What this module is for
**Web server** publishes over HTTP/HTTPS the files of a File manager source, with domain names, certificates, authentication, statistics and, if needed, data and an API.

## Getting started
1. Flag the source **Web publishing** in the File manager.
2. Add an instance: names (FQDN), HTTP or HTTPS port, source, sub-folder.
3. **Check configuration**, then save.

## Features
### Status and Traffic
Listening state, names, certificate, connections; requests, errors, latency, visitors, most active files and addresses; CSV export.

### Access log
Filter by HTTP status or path.

### Access (administrator)
Basic accounts, API tokens (shown only once) and temporary signed links.

### Templates & data
`<ol-data …/>` tags in HTML pages are replaced by data read from an attached database, limited to the ticked tables and columns. A generator produces the tag.

### REST API
Declared endpoints over a database (list, read, create, update, delete), with OpenAPI documentation. It requires a protected site.

### Publish a repository
**Repository** tab (operator or administrator), when the GitHub or Gitea module has an instance: pick the instance, repository, branch and optionally a folder (`dist`, `public`…), then **Publish**. Files are copied into the site source (under its root folder): files with the same name are replaced, nothing is deleted, no build runs, hidden files are skipped and symbolic links rejected. The source must allow writing for your role. **Redeploy** copies the latest version. Note: whoever can push to the branch decides what gets published at the next redeploy, `<ol-data>` tags included.

### Widget
Requests per minute, errors and certificate expiry.

### Load balancing
A site replicated on several nodes and exposed through Traefik is balanced automatically. Each node answers `204` on `/.well-known/ologicos-health`, without authentication, for a load balancer health check.

## Configuration
| Section | Fields |
| --- | --- |
| Identity | Domain names, default site of the port. |
| Network | Ports, listen address, trusted proxies. |
| TLS | Vault or self-signed certificate, HTTPS redirect, HSTS. |
| Content | Source, sub-folder, default documents, error pages, SPA fallback, listing, denied patterns. |
| HTTP | Compression, cache, headers, CORS, forced download. |
| Access | Basic, token, OlogicOS portal, sign-in form (templates or HTML), public paths, IP filters, rate limit. |

Without HTTPS, credentials travel in clear text: use the HTTPS port or a TLS proxy.

## Troubleshooting
| Message | What to do |
| --- | --- |
| Source not publishable | Enable “Web publishing”; it must be on the same node as the site. |
| Name already used / another default site | Change the name or port. |
| Port refused or already used | Choose another allowed port. |
| Certificate required, invalid or expired | Replace it or regenerate the self-signed one. |
| The API requires a protected site | Enable authentication. |
- The “Data as of …” badge means refreshing is failing: the status tab shows the last data received until the service is back.
