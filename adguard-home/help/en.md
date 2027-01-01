## What this module is for
**AdGuard Home** monitors and administers your AdGuard Home servers: DNS statistics, query log, local rewrites and filter lists.

## Getting started
1. Add an instance: base URL, AdGuard Home user and password.
2. **Test connection**: version, protection state and DNS port are shown.

## Features
### Dashboard
Queries and blocks over 24 h, processing time, threats, traffic chart, rankings (domains, clients, upstreams) and alerts. Protection can be paused (1, 5, 15 min, 1 h or with no limit) then re-enabled.

### Query log
Search by domain or client, blocked/allowed filter, auto refresh. **Allow** or **Block** adds a rule for the domain and its subdomains.

### DNS rewrites
Add, edit, delete. With several instances, replicate a rewrite or synchronize them all (nothing is deleted elsewhere).

### Lists & rules
Enable, add, remove and refresh lists; custom rules (`||domain^` blocks, `@@||domain^` allows); blocked services.

### Widget
DNS activity and a 5-minute pause.

Widget models: when adding to the desktop, the **Model** list offers, besides **Standard**: **Top 10 domains**, **Top 10 clients**, **Top 10 blocked domains**. The model can be changed later with the widget's gear button (**Widget settings**). The “all instances” view only exists with Standard.

## Configuration
| Field | Purpose |
| --- | --- |
| Base URL | E.g. `http://192.168.10.10:3000`, without credentials. |
| Username, Password | AdGuard Home account. |
| Ignore certificate errors | Enabled by default (self-signed). |
| Polling interval (s) | 15 by default. |
| Alert if protection stays off (min) | 30 by default. |

## Troubleshooting
- **Invalid base URL**: start with `http://` or `https://`.
- **Password requested**: after a URL change it must be entered again.
- **Outdated list**: use **Refresh filters**.
- **DNS service not running**: check AdGuard Home itself.
