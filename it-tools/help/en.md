## What this module is for
The **IT Toolbox** gathers network, security and development utilities, with no third-party service.

## Getting started
Nothing to configure: open the module and pick a tool. **Ctrl+K** searches, the star adds to favorites.

## Features
### Network & infrastructure
IPv4/IPv6 subnets (with IPv4 VLSM split), MAC addresses, X.509 certificate, cron expressions, RAID/ZFS calculator, DNS lookup, remote TLS inspector, TCP port check.

### Security & credentials
Passwords and passphrases (with entropy), SSH keys, hashes, JWT decoder. A result can be **saved to the Vault**.

### Development & data
JSON/YAML/XML, encoders, regex tester, timestamp converter, text diff.

### Widget
Your favorite tools.

Each tool's badge shows whether it runs **in the browser** or through a **server request**. Tools querying the server are reserved for administrators and operators. The port check targets private networks only, unless configured otherwise.

## Configuration
No fields.

## Troubleshooting
- **Too many requests**: try again in a minute.
- **JWT signature**: the decoder shows the content without verifying it.
- **SSH private key**: generated on the server, not stored and without passphrase; save it right away.
- **X.509 certificate**: paste the certificate only, never the private key.
- **Regex interrupted**: the pattern causes excessive backtracking.
