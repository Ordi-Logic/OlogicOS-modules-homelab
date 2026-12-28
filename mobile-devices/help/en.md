## What this module does
**Phones** links Android phones to OlogicOS: presence, battery and free storage, with alerts.

The Android app (10 or later) is downloaded from the OlogicOS GitHub releases; the link is in **Add a phone**. Allow installing apps from that source.

## Getting started
1. Open **Phones**, then **Add a phone**.
2. Check the server address: it is the one the phone will use, over `https`, also reachable away from home if you need that (reverse proxy or VPN).
3. **Generate code**, then scan it with the app. The code lasts 5 minutes and works once.

The phone becomes a **private** instance of the account that generated the code: only that account and administrators can see it.

## Features
- Online or offline, last contact, model and Android version.
- Battery, battery history and free storage.
- Alerts: storage almost full, low battery, phone offline (disabled by default).
- **Make it ring**: the phone rings for 30 seconds at alarm volume, even when silenced. The request is dropped if the phone stays unreachable for 2 minutes.
- **Message**: text shown as a notification, kept for 7 days while the phone is unreachable.
- **Notifications**: your OlogicOS alerts (warning and above), with the same rights and preferences as browser notifications.
- **Revoke access**: the phone can no longer send anything. Deleting the instance does the same and erases its history.

### Widget
Battery and storage of one phone, or the list of phones.

## Settings
| Field | Purpose |
| --- | --- |
| Send interval (minutes) | Frequency requested from the app (15). |
| Offline after (minutes) | Silence after which the phone is reported offline (120). |
| History kept (days) | How long measurements are kept (30). |

Alert thresholds are set in the **Alert rules** tab of the instance.

## Licence
Phones do not count towards the instance quota: 3 in the Community edition, unlimited in Pro and Enterprise.

## Troubleshooting
- **Address rejected**: the address must start with `https://`.
- **Code rejected by the app**: it expired or was already used; generate another one.
- **No notification**: allow the app's notifications and let it run in the background.
- **Phone offline**: check that it can reach the server and that battery saving does not stop the app.
