## What this module does
It creates and renews TLS certificates (Let's Encrypt, internal CA or self-signed) and stores them in the vault. The web server, FTP server, Traefik and the OlogicOS interface take them from there.

## Getting started
1. Add an **issuer** (an instance) and pick its type:
   - **Internal CA**: for the local network. You install the authority once on your devices.
   - **Let's Encrypt**: publicly trusted certificates. Enter the email, accept the terms, start with "staging" for tests.
   - **Self-signed**: a standalone certificate per service; browsers will warn.
2. Open the module and click **New certificate**.
3. In the service to secure (web site, FTP server), choose the "Site TLS certificate" from the vault and select the certificate.

On renewal, linked services are updated and restarted automatically (ongoing FTP sessions are dropped).

## Features
### Certificates
Certificate list: names, state, expiry, auto-renew, **Renew**, **Delete**. A certificate used by a service cannot be deleted. Renewal happens 30 days before expiry (in the last third for short-lived certificates).

### Let's Encrypt validation
| Method | When to use it |
| --- | --- |
| Automatic DNS (DNS-01) | DNS account added in Domains & DNS or Cloudflare. The only automatic method for `*.` wildcards. |
| Web server, port 80 (HTTP-01) | The domain points to this server and port 80 is reachable from the Internet (publish it with Docker: `"80:80"`). |
| Manual DNS | Provider without an API: create the displayed TXT records then click **Validate**, at every renewal. |

### Interface HTTPS (administrators)
Choose a vault certificate: OlogicOS then also answers over HTTPS, port 3443 by default (`OLOGICOS_HTTPS_PORT`). HTTP access stays open.

### Traefik
Enable "Use OlogicOS certificates" in the Traefik instance: shared certificates are installed and kept up to date.

### Widget
Certificate count per issuer, next expiry and items to check.

Other widget model, **Certificate timeline** (pick it in the “Model” list, when adding or from the gear): every certificate of the chosen issuers, sorted by days left. Failures and manual validations come first, marked “Needs attention”.

## Configuration
| Field | Role |
| --- | --- |
| Issuer type | Internal CA (default), Let's Encrypt or self-signed. |
| Internal CA name | Name shown in certificate stores. |
| Email, environment, terms | Let's Encrypt account. "staging" is not trusted by browsers. |
| Local certificate lifetime | 397 days by default (maximum for the internal CA). |

## Troubleshooting
- **Validation refused**: check that the domain points to the right place (HTTP-01) or that the DNS account really manages the zone.
- **Rate limit reached**: Let's Encrypt limits attempts; use "staging" for tests. Automatic retries back off (1 h to 24 h).
- **Browser warning with the internal CA**: the authority is not installed on that device.
- **Deleting an issuer**: its certificates stay in the vault but are no longer renewed.
