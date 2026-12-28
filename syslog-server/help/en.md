# Syslog Server

Receives the logs of your devices (firewall, switches, access points, NAS), keeps them for the chosen period, then deletes them automatically.

## Getting started
1. Create a server: protocols (UDP and TCP on 514 by default, TLS on 6514), retention period.
2. List the **allowed sources**, one per line: `192.168.1.1 OPNsense` or `192.168.1.0/24`. **With no source, nothing is recorded.**
3. Configure the device to send its log to the OlogicOS address.

Don't know a device's address? Send first, then open the **Sources** tab: the rejected address shows up with an **Allow** button.

## OPNsense
*System › Settings › Logging*, *Remote* tab, **Add**:
- *Transport*: UDP(4), TCP(4) or TLS(4), matching the enabled protocol;
- *Hostname*: the OlogicOS address; *Port*: the server's port;
- *rfc5424*: checked (recommended) or not, both formats are read.

Then **Apply**. Firewall lines (`filterlog`) are decoded into columns (action, interface, addresses, ports). Enable logging on the rules you want to see.

With TLS, OPNsense may require the server certificate to be trusted and a client certificate to be selected in the destination; OlogicOS does not verify the client certificate.

## Browsing
- **Logs** tab: filter by period, severity, text, firewall action and port; **Live** shows new messages.
- **Alerts** tab: a rule (severity, source, program, text, action) raises an event from N messages within a window, with a quiet time. The message itself is not copied into the event.

## Retention
The period is set per server and also applies to messages already received. The maximum number of messages is a safety net: the oldest ones are removed beyond it. Logs are **not** included in the full backup.

## Port 514 refused
- **Docker**: publish the ports in `docker-compose.yml` (`"514:514/udp"`, `"514:514"`, `"6514:6514"`).
- **Native install**: a non-root process cannot open a port below 1024. Use 5514, or run as root `sysctl -w net.ipv4.ip_unprivileged_port_start=514` (make it permanent in `/etc/sysctl.d/`).

## Privacy
UDP and TCP travel in clear text. Logs may contain sensitive data: share the server accordingly.
