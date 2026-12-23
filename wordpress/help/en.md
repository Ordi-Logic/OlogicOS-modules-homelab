## What this module is for
**WordPress** monitors and manages your sites through their native REST API: health, latency, posts, drafts, comments and plugins.

## Getting started
1. In WordPress: Users › Profile › **Application Passwords**, create one.
2. Add an instance: site URL, username, application password, then **Test connection**.

## Features
### Overview
Health, latency, account and role, number of posts, drafts, pages, pending comments and active plugins.

### Content & moderation
Search and filter posts, **Quick draft**, publish, move to trash; approve or trash comments.

### Plugins
List, version and activation (operator role required).

### Widget
Availability, posts, drafts, comments and latency.

## Configuration
| Field | Purpose |
| --- | --- |
| Site URL | Prefer `https://`. |
| Username, Application password | The account's role determines the visible sections. |
| Timeout (ms) | 10000 by default. |
| Polling interval (s) | 300 by default. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| REST API not found | Check permalinks and that no plugin blocks the API. |
| Section unavailable | The account lacks rights. |
| Invalid response (not JSON) | A security plugin or cache intercepts the call. |
| Request limit | Increase the interval. |
