# Published transportation schedules

The Transfer Planner now uses Node.js Fetch and Cheerio to read public HTML from
[Asamaru buses](https://transportation.asamaru.net/) and
[Asamaru trains](https://train.asamaru.net/). No API account or API key is required.
All TAGO code and network requests have been removed. Old authentication keys in
the private office configuration are ignored and may be removed.

In **office mode**, timetable requests go through the office server, sharing its
cache and request limits across computers. In **standalone mode**, the desktop app
runs the same scraper in its main process without an office server. Its 24-hour
cache is stored in `transport-cache` inside the app's user-data folder, and its
windows share one request queue. Refresh works in either mode. Internet access is
needed to fetch new schedules; existing cache behavior is the same in both modes.
An office connection failure does not silently switch to standalone scraping:
select Standalone in Server settings when you want to work locally.

Choose Intercity bus, Express bus, or Train, then select the departure and arrival
terminals in the existing searchable, scrollable dropdowns. The directories are
discovered automatically from the sites' terminal/station links. Names remain
separate when their source URLs differ. The AS-prefixed IDs identify website
directory entries; they are not government terminal IDs or route IDs. Subway
lookup is unavailable for now.

Search uses the site's currently published results. There is no travel-date
picker. Bus schedules are published weekday timetables, not date-specific booking
availability. For trains, each destination has several date sections; the scraper
uses only its default first date and preserves the dates actually printed beside
departure/arrival times. It never combines separate days into one timetable.

The result shows the origin, destination, service/class, departure and arrival
times, adult fare (KRW), duration, source link, source last-updated date and retrieval
time. Unknown values stay unknown. Times such as 24:13 display as 00:13 (+1 day).
Only exact duplicate departures are removed: simultaneous 일반, 우등, premium,
night buses and different trains all remain visible. Confirm operations with the
terminal/operator: published weekday schedules may differ from actual daily operations.

## Cache and source access

The office server stores parsed directory and departure-terminal pages for 24 hours
in `transport-cache` beside its database. Every office client shares that cache,
including after a server restart. Nothing is stored in the app installation folder.
**Refresh from website** bypasses the selected departure timetable's cache.
**Refresh terminal list** rediscovers the directory. Concurrent requests for a
page share one download. Changing the destination reuses the same departure page.

The scraper fetches the full departure-terminal timetable once, rather than each
route page. For example:

`https://transportation.asamaru.net/시외버스/시간표/전주시외버스공용터미널/`

It extracts all destination tables, then selects 군산시외버스터미널 locally. It does
not crawl every terminal timetable in the background. Train departure pages use
`https://train.asamaru.net/시간표/<discovered-station-slug>/`.

The server identifies itself as `WhiteWashTransferPlanner/1.0`. Before downloading
HTML, it checks each host's robots.txt (cached up to 24 hours). Disallowed requests
and policy-check failures stop the download. A missing robots.txt (HTTP 404) imposes
no directives. Requests are serialized across both hosts, at least two seconds
apart, respecting a longer Crawl-delay. Crawl delays above 30 seconds stop interactive
lookup. HTTP 429/503 pauses requests for at least a minute and respects Retry-After.
There is no browser automation, login, CAPTCHA bypass or alternate proxy.

On a temporary network failure, an existing cached timetable can be displayed with
an explicit warning and its original retrieval time. Access restrictions and parser
changes do not silently fall back to cached data. Missing routes produce an empty
result with a clear explanation, not a claim that no real-world service exists.

## Build and update

Run `npm.cmd install`, `npm.cmd run build`, and `npm.cmd run build:server`. The
generated `office-server` directory includes Node, the scraper and its production
dependencies. Distribute the whole directory; do not copy only `server/index.js`.
Replace the deployed program files, keep the existing private configuration,
certificates, database and backups, then restart the office server and reopen the app.
No configuration changes are required. The server needs outbound HTTPS access to
the two source hosts and write access beside its database for the cache.

Run `npm.cmd run test:transport` for parser, caching, HTTP failure and access-policy
tests. The optional live check `node tests/transport.live.cjs` reads just the two
directories and selected departure pages, sharing a local cache. It is separate
from offline tests because published data and access policies can change.
