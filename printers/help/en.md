## What this module is for
**Network printers** monitors your printers (SNMP, IPP/IPPS): supplies, trays, counters, alerts, and printing PDF reports.

## Getting started
Add one instance per printer with its address. The “auto” protocol tries SNMP then IPP. Print the test page to validate.

## Features
### Supplies
Toner or ink levels, drum, waste container, fuser.

### Hardware & trays
Model, serial number, page counter, display message, active errors, paper trays and link to the printer's web interface.

### Queue & history
Level trends, pages per day and jobs sent from OlogicOS (reports, scheduled reports, Co-Pilot, test).

### Widget
Printer state and levels.

## Configuration
| Field | Purpose |
| --- | --- |
| IP / FQDN, Protocol | `auto`, `snmp` or `ipp`. |
| SNMP version, community, port | v1/v2c: community (`public` by default). |
| SNMPv3 user and keys | v3 only. |
| IPP port, path, IPPS | 631 and `/ipp/print` by default. |
| Direct PDF on port 9100 | Fallback, only if the printer accepts PDF. |
| Allow printing | Enabled by default. |
| Default paper and duplex, Location | Preferences. |
| Polling interval (s) | 120 by default. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| Printer unreachable | Check the address and that SNMP or IPP is enabled. |
| Levels unavailable | The printer does not publish them. |
| PDF format not supported | It does not accept direct PDF. |
| TLS required | Enable IPPS. |
| Printer blocked | Clear the jam or add paper. |
