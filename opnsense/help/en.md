## What this module is for
**OPNsense** monitors and configures your firewalls through their REST API: state, network, rules, services, certificates, reverse proxy and updates.

## Getting started
1. In OPNsense, create an API key and secret for a user.
2. Add an instance: host, key, secret, then **Test connection**.

## Features
### Overview
Resources, temperature, PF states, WAN throughput, gateways (latency, loss, jitter).

### Interfaces & Network
Interfaces, ARP table, DHCP leases.

### Firewall & Aliases
Search, add, edit and toggle rules and aliases. Changes stay pending until **Apply configuration**. Port forwards (NAT, OPNsense 26.1+) can be listed and disabled through the Co-Pilot, after approval.

### Services & System
Start, stop, restart services; logs; check for and install updates (major upgrades are done in OPNsense); reboot the firewall by typing the requested word.

### ACME / SSL certificates
Accounts, validation methods (HTTP-01, DNS-01), certificates, renewal and related actions.

### HAProxy and Nginx
Manage servers, pools, conditions and rules. The configuration is tested (configtest) before being applied. The **Quick Publish Wizard** publishes a web service in one step, and rolls everything back on failure.

### Widget
State, gateways and updates.

Widget models: when adding to the desktop, the **Model** list offers, besides **Standard**: **Gateways**, **Network interfaces**. The model can be changed later with the widget's gear button (**Widget settings**). The “all instances” view only exists with Standard.

## Configuration
| Field | Purpose |
| --- | --- |
| Host, HTTPS port | Port 443 by default. |
| API key and secret | API access. |
| Ignore certificate errors | Enabled by default. |
| Polling interval (s) | 30 by default. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| Plugin not installed | Install HAProxy, Nginx or ACME in OPNsense. |
| Configuration test failed | Nothing was applied: fix the reported error. |
| Object still in use | Remove what references it first. |
| Only a major release is available | Upgrade from OPNsense. |
| An operation is already running | Wait for it to finish. |

An update or reboot interrupts all traffic going through the firewall.
