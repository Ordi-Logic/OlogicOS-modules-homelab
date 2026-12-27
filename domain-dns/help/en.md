## What this module does
**Domains & DNS** manages your DNS records and dynamic DNS, and tracks domain expiry. It never buys or renews a domain.

## Getting started
1. Add an instance: one instance = one provider and one account.
2. Pick the provider and enter its credentials (see the table).
3. **Test connection**.

| Provider | Credentials | What you can do |
| --- | --- | --- |
| AWS Route 53 | IAM access key and secret key | DNS, expiry of domains registered at AWS |
| Azure DNS | Tenant, application, secret, subscription | DNS |
| Google Cloud DNS | Service account JSON key | DNS |
| GoDaddy | Personal access token | DNS (no SRV or CAA), expiry |
| easyDNS | Username, token, key | DNS (A, AAAA, CNAME, MX, TXT, NS) |
| DNS Made Easy | API key and secret key | DNS |
| Cloudflare | API token | DNS and proxy |
| DynDNS | Username and updater key | IP update only |
| DuckDNS | Token | IP and TXT update |

easyDNS and DNS Made Easy have not yet been validated against a real account: start with a test zone.

## Features
### Domains
Expiry, days left, name servers. The date comes from the registrar when its API allows it, otherwise from public RDAP, otherwise from your manual entry. Some extensions have no RDAP: the date stays “Unknown”. An alert is raised before expiry (30 days by default) and when name servers change.

### DNS records
A record set groups all values of one name and type (one per line). Aliases and routing policies are read-only.

### DDNS
Keeps the public IP of the site up to date. With zone providers the record must already exist. Do not track the same name with the Cloudflare module. With DynDNS and DuckDNS an update is sent only when the IP changes. After a refusal, updates are suspended: fix the configuration or click **Sync now**.

### Log
Who did what, without values or secrets.

## Troubleshooting
- **Credentials rejected**: check the key and its permissions.
- **GoDaddy “Insufficient permissions”**: the account must hold at least one domain and the token the required scopes.
- **easyDNS with no zone**: check the username.
