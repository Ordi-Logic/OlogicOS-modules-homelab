## What this module does
**Phones** links Android phones to OlogicOS: presence, battery, free storage, location, network and mobile data, with alerts.

The Android app (10 or later) is downloaded from the OlogicOS GitHub releases; the link is in **Add a phone**. Allow installing apps from that source.

## Updating the app
When a newer version is released, the phone's page says so: **Update** sends it to the phone, which downloads the APK from your server. The **Update the app automatically** option (phone settings, off by default) does it without a click, at most once a day.

- The first time, Android asks you to allow OlogicOS to install apps, then to confirm. Tap the notification. After that, from Android 12, the installation may need no confirmation.
- An app older than version 0.4.0 cannot update itself: install the new one by hand, once.
- The server must be able to reach GitHub. Android rejects any APK signed with another key.

## Getting started
1. Open **Phones**, then **Add a phone**.
2. Check the server address: it is the one the phone will use, over `https`, also reachable away from home if you need that (reverse proxy or VPN).
3. **Generate code**, then scan it with the app. The code lasts 5 minutes and works once.

The phone becomes a **private** instance of the account that generated the code: only that account and administrators can see it.

## Features
- **Phones shown**: tick one or more phones; each gets its own column (at least one stays ticked).
- Sections are closed when the window opens: click a title to open it, column by column.
- Online or offline, last contact, model and Android version.
- Battery, battery history and free storage.
- Alerts: storage almost full, low battery, phone offline (disabled by default).
- **Make it ring**: the phone rings for 30 seconds at alarm volume, even when silenced. The request is dropped if the phone stays unreachable for 2 minutes.
- **Message**: text shown as a notification, kept for 7 days while the phone is unreachable.
- **Notifications**: your OlogicOS alerts (warning and above), with the same rights and preferences as browser notifications.
- **Approvals** (app 0.6.0): when the Co-Pilot waits for your consent, the notification offers **Approve** and **Reject**. Approving asks you to unlock the phone, if it has a lock. A destructive action only offers **Reject**: tap the notification to see the request.
- **Revoke access**: the phone can no longer send anything. Deleting the instance does the same and erases its history.

## File exchange
On a phone's page, **Accessible files** links storages to **that phone**: a whole storage or a single folder, **read** or **read and upload**. Nothing is accessible by default.

On the phone (app 0.5.0 or newer):
- **Files** menu: browse, download (into `Downloads/OlogicOS`), upload files, create a folder;
- from another app: **Share → OlogicOS**, pick the folder, confirm.

Security:
- The phone can **neither delete, rename nor overwrite**: an existing file yields "name (2)".
- It never has more rights than its owner. An operator only sees the storages an administrator opened to them.
- Removing the link, revoking or disabling the phone cuts access at the next request (a transfer already running completes).
- The app asks for the phone to be unlocked, when it has a screen lock.
- Uploads and downloads are recorded in the event log.

## Location, network and data
Nothing is sent without consent given **on the phone**, category by category (app > Status > Shared data). The console can only restrict.

- **Map**: a single one for all ticked phones, each in its own colour, with track over 24 hours, 7 or 30 days and zones. It frames every position; after moving it, **Show all** brings them back.
- **Location and zones** (per phone): last position with its accuracy, **Locate now** and **Centre on the phone**. Visible to the phone owner and administrators only; viewing someone else's phone is logged. **Erase locations** deletes the location history.
- **Zones**: put the map cross, name the zone, choose the radius (50 m minimum, 10 zones per phone). Entering and leaving are events that can be turned into alerts in **Alert rules**.
- **Network**: Wi-Fi or cellular, operator, generation, signal, usage for the month. The Wi-Fi name follows the same rules as the location.
- **Map background** (admin): OpenStreetMap by default, relayed by the server.

For employee devices, informing people, justifying the collection and limiting its retention remain the organisation's responsibility (Law 25, GDPR).

### Widget
Battery and storage of one phone, or the list of phones.

Other widget model, **Device map** (pick it in the “Model” list, when adding or from the gear): the last position and zones of the chosen devices on one map. Only devices you manage that share their position appear; the others are counted below the map.

## Settings
| Field | Purpose |
| --- | --- |
| Send interval (minutes) | Frequency requested from the app (15). |
| Offline after (minutes) | Silence after which the phone is reported offline (120). |
| History kept (days) | How long measurements are kept, locations included (30). |
| Update the app automatically | Offers each new version to the phone (off). |
| Receive location / network / data usage | Restricts what the server accepts. |
| Track location from / until | Time window (phone time) outside which no location is recorded. Empty: always. |
| Monthly mobile data quota (GB) | Basis of the quota alert (0: none). |

Alert thresholds are set in the **Alert rules** tab of the instance.

## Licence
Phones do not count towards the instance quota: 3 in the Community edition, unlimited in Pro and Enterprise.

## Troubleshooting
- **Address rejected**: the address must start with `https://`.
- **Code rejected by the app**: it expired or was already used; generate another one.
- **No notification**: allow the app's notifications and let it run in the background.
- **Phone offline**: check that it can reach the server and that battery saving does not stop the app.
