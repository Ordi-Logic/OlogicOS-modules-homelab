## What this module is for
**VoIP.ms** follows your telephony account: balance, SIP sub-accounts, DID numbers, calls, voicemail and SMS.

## Getting started
1. In the VoIP.ms portal (SOAP and REST/JSON API): enable the API, set an API password and whitelist OlogicOS's public IP address.
2. Add an instance with your email and that password, then **Test connection**.

## Features
### SMS messaging
Conversations, new message and group broadcast (50 recipients at most, 10-digit North American numbers). The counter shows the number of segments (70 characters with special characters). Sending needs the operator or administrator role.

### SIP sub-accounts and DID numbers
Registration, server and device of each sub-account; DID routing, editable (sub-account, forwarding, voicemail, IVR, queue).

### Call log and voicemail
Incoming, outgoing and missed filters; duration and cost; listen to messages.

### Widget
Balance, registered sub-accounts and new SMS.

## Configuration
| Field | Purpose |
| --- | --- |
| API email, API password | API access. |
| Default DID (SMS) | Suggested sending number. |
| Low balance threshold (USD) | 10 by default. |
| Sync SMS automatically | Enabled by default. |
| Polling interval (s) | 60 by default. |
| Inbound SMS webhook token | Optional: instant reception. Copy it before saving, then paste the displayed URL into the DID's “SMS URL Callback”. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| IP not authorized | Whitelist the server's public IP. |
| API disabled | Enable it in the portal. |
| SMS not enabled on this DID | Enable SMS on the number. |
