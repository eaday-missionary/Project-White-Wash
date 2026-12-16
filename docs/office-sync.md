# Office syncing — Windows setup and operations

All implementation work belongs on branch `office-sync`. Office mode is an explicit choice; a server outage never enables standalone storage. This guide also contains the release acceptance checklist. Complete it on two office computers before using the system for live work.

## Storage audit

Update the portable server and desktop clients together. New offices and standalone workspaces include 57 terminals and stations, 143 connections and 28 areas. The first route edit saves the complete network. Existing route libraries keep their saved entries and deletions. Other content starts empty. Existing office records stay in place. Local planner preferences affect the next generation on that computer. They do not transfer to coworkers. The Web uses one conflict check for the entire graph.

| Feature                                                                        | Standalone authority                                                    | Office authority                                                                           |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Software and resource tutorials, links, attachments                            | Electron userData/white-wash-data/content.json                          | SQLite software/tutorial records                                                           |
| Tree nodes, root/sibling ordering, information tutorials and timeline sectors  | localStorage tree-of-wisdom:nodes                                       | SQLite node records and roots:tree                                                         |
| Node type                                                                      | Derived from children and information                                   | Same derivation                                                                            |
| Sidebar/dashboard/menu labels                                                  | Source code; no existing content editor                                 | Source code                                                                                |
| Transfer Planner workbook, schedules, stations, connections, areas and tickets | Local records                                                           | Shared SQLite records, including selected alternatives. Text outputs derive from tickets.  |
| General and Trainer settings, workbook view                                    | Local preferences                                                       | Local preferences                                                                          |
| Media Repository                                                               | OneDrive                                                                | OneDrive, including collection names. Only attachment references belong in shared records. |
| Support and scrolls                                                            | Placeholder pages                                                       | Same                                                                                       |
| The Web                                                                        | Session only                                                            | One shared graph revision for nodes, names, colors, links and positions                    |
| Playground controls                                                            | In-memory UI demonstration                                              | Same                                                                                       |
| Search, tabs, expanded items, scroll, zoom                                     | Local React/UI state                                                    | Local React/UI state                                                                       |
| Connection mode, address, folder, token                                        | userData/office-settings.json; token encrypted with Windows safeStorage | Local only                                                                                 |
| Office working copy, pending operations and editor drafts                      | Not used by standalone content                                          | Renderer localStorage, scoped to server address                                            |
| Editor attachments                                                             | Selected OneDrive library                                               | Same library, including renamed collections                                                |

Tutorial steps and timeline sectors belong to their containing record. Editing different nodes/resources is independent. Two people editing different steps of the same tutorial conflict intentionally. Tree changes from a single save are transactional. Concurrent edits to a parent/sibling list may conflict even if they seem visually separate.

## Build and distribute (developer)

Use Windows with Node 24.12+ (or the currently tested Node 26), install dependencies with `npm.cmd ci`, then:

```
npm.cmd run build
npm.cmd run build:win
npm.cmd run build:server
npm.cmd run test:office
npm.cmd run test:office:ui
```

Distribute the Electron Windows installer from dist and the entire generated `office-server` folder. That folder includes node.exe and compiled TypeScript, so office operators need no npm, TypeScript, or development environment. The package includes NODE-LICENSE.txt from the same Node installation as the bundled executable. The portable folder must be built on Windows for Windows. The development start command is `npm.cmd run start:server -- C:\WhiteWashConfig\office-config.json`.

## Choose and prepare the server computer

1. Choose one reliable office Windows computer, normally on and connected by Ethernet. Install/extract the server under `C:\WhiteWashServer`, outside OneDrive. Choose live data `C:\WhiteWashData\live\office.sqlite`, configuration/certificate files in `C:\WhiteWashConfig`, and backups in `D:\WhiteWashBackups` (or a separate folder if there is no second drive). Restrict these folders to the server account and administrators using Windows Security permissions. Never place credentials, the live DB, WAL/SHM files, or database backups in Git or OneDrive.
2. Ask the network administrator for a DHCP reservation for the server's network adapter. Give it a stable local DNS name, for example `whitewash-office`, and record its reserved private IPv4 address. Do not use a public address or router port forwarding.
3. Obtain an office-trusted TLS certificate with Server Authentication and DNS/IP SAN matching the address clients will use. An administrator may use an internal CA or a self-signed office certificate. Export PEM certificate and unencrypted PEM private key for Node into the restricted config folder; protect the key using Windows file permissions. Install the issuing CA (or self-signed certificate) in Trusted Root Certification Authorities on each app computer. The app uses Electron's native Chromium network stack and Windows certificate verification; it does not disable certificate validation. A self-signed server certificate can be trusted in the app user's Current User Trusted Root store, or in Local Machine Trusted Root for all users. The app transport does not depend on Electron's Node TLS root handling, which rejected an explicitly trusted self-signed server certificate in the tested Electron runtime. Test matching names and certificate expiry. Do not send the private key to clients.
4. Generate a random access token of at least 32 characters using a password manager. Create this private JSON file at `C:\WhiteWashConfig\office-config.json` (all paths absolute):

```json
{
  "host": "192.168.1.50",
  "port": 47831,
  "database": "C:\\WhiteWashData\\live\\office.sqlite",
  "backups": "D:\\WhiteWashBackups",
  "retention": 168,
  "certificate": "C:\\WhiteWashConfig\\office-cert.pem",
  "key": "C:\\WhiteWashConfig\\office-key.pem",
  "token": "REPLACE-WITH-A-RANDOM-OFFICE-SECRET-AT-LEAST-32-CHARACTERS"
}
```

5. Start from Command Prompt:

```
C:\WhiteWashServer\Start-Office.cmd C:\WhiteWashConfig\office-config.json
```

The console should say the office server is ready. It runs independently of Electron windows. Keep the window open for this first test. 6. In Windows Defender Firewall with Advanced Security, create an inbound TCP rule for local port 47831, Private profile only, remote scope Local subnet (or the exact office subnet), and the bundled node.exe program. Do not allow Public profiles. Ensure Windows marks the office network Private. With administrator PowerShell, an equivalent rule is:

```powershell
New-NetFirewallRule -DisplayName 'White Wash Office' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 47831 -Profile Private -RemoteAddress LocalSubnet -Program 'C:\WhiteWashServer\node.exe'
```

7. Use Task Scheduler to create `White Wash Office Server`: trigger At startup; run whether the dedicated server account is logged on or not; action `C:\WhiteWashServer\node.exe`, arguments `"C:\WhiteWashServer\app\server\index.js" "C:\WhiteWashConfig\office-config.json"`, start in `C:\WhiteWashServer`. Enable restart on failure every minute and disable the execution time limit. Ensure that account can read TLS credentials and write data/backups. Stop the manual console instance before starting the task. Test a reboot and inspect task history.
8. In Settings → System → Power, keep the server awake while plugged in during office use. Screen sleep is fine. Follow office IT policy for updates and power protection.

## Connect apps and migrate one authoritative computer

1. On the computer with the best current content, open Office settings and export this computer for review/recovery before changing mode. Keep its standalone app data and media backed up separately. Sign in to OneDrive and confirm access to the shared collection.
2. Set Office shared, `https://whitewash-office:47831`, access token, and the local OneDrive media folder, then Apply and reload. On the original computer the default is:

```
C:\Users\KoreaSeoulSouthMissi\OneDrive - Church of Jesus Christ\Korea Seoul South Mission - 서울 남 선교부 B_Hive\5 Tech & Social Media Specialist\Project White Wash Media
```

3. Test saved connection. **Skip initialization to use the built-in route network without importing personal data.** Only for an intentional import into an empty database, choose Initialize empty office on the source computer. This includes its saved tree, software, tutorials, workbook, manual schedules and tickets. Import station networks separately through Route Planner. Choose a backup JSON location when asked. Initialization copies legacy media into images/videos under OneDrive, hashes file contents to reuse duplicates, updates references, and commits records in one transaction. The legacy dataset is retained. Missing legacy media aborts import; resolve it and retry. A failed copy may leave an unreferenced media file, which a retry reuses. Initialization is allowed only on an empty server and has a durable retry ID. If the response was lost, reconnect/retry from pending state instead of initializing again.
4. On every other computer, export any additional standalone work for human review first. Select Office shared, the same address/token, and that computer's corresponding local shared OneDrive folder. Test and apply. It downloads shared content; it never automatically uploads the old local dataset. Additional exported work must be reviewed and entered deliberately through editors; there is no automatic merge/import of additional exports.
5. Media references are filenames within typed images/videos directories, never computer-specific absolute paths. Imports use SHA-256 filenames and byte comparison via hashes, with exclusive writes. Different bytes get distinct names; OneDrive handles transfer. Online-only access reads the existing file in place to trigger hydration. The UI displays a delayed-download message after one second, allows retry, and opens media when the read completes. Missing files have a separate message. There is no application media cache.

## Daily use, recovery, backups, and updates

### Information saves rejected after a desktop update

Information items with just text and empty optional titles are valid. Older server validators reject the newer Information format with `Invalid record; check required fields, links and attachments.` Updating the desktop installer does not update a separate office server.

On the server computer, stop the White Wash Office Server scheduled task and any manually started server console. Back up the installed server program folder, then replace its `app` folder and bundled Node runtime with those from the matching generated `office-server` package. Keep the existing private configuration, certificates, live database and backups. Start the same task or `Start-Office.cmd` with the existing configuration path. Copying files without restarting leaves the old validator running.

In the updated desktop app, open Office settings and choose **Test saved connection**. A matching restarted server reports **Information and tutorial containers are supported**. Retry **Save** in the Information editor. Pending edits and local drafts are retained when a save is rejected. If the server reports support but still rejects a save, export recovery data and review the rejected records rather than resetting the office database.

Save buttons submit immediately. Save all collects open editors and saves valid records; incomplete input remains a local draft with an explanation. Autosave runs every 60 seconds. Network retry runs every 15 seconds and after live connection events. Edits during an in-progress save stay pending for the next save. The bar shows server status and the last acknowledged save time; locally preserved editor drafts are separately identified. To recover an unsubmitted editor after restart, navigate to the same item and open its editor (or Add for a new resource). Export recovery data before switching modes or clearing app data. Cancel/Discard removes the unsubmitted editor draft, but does not undo confirmed changes. If a submitted save has an unknown outcome, the editor explains that it must reconnect and confirm that outcome before it can discard safely.

On conflict, expand latest saved records and pending edits, compare the JSON, then keep reviewed edits pending or use latest and discard the pending batch and open editor drafts. Keeping edits does not bypass validation or further revision checks. For structural conflicts, a tree may require using latest then manually reapplying the desired move/deletion. Export work before discarding. The interface deliberately uses record JSON so every field is visible, rather than offering an automatic merge.

Backups use SQLite's consistent online backup API on startup and hourly; retention is a count of completed backups. Check the backup folder timestamps regularly and monitor the task's error output for backup failures. Backups include content, revisions, office identity and retry receipts. They contain media references only: separately protect the OneDrive collection using your organization's retention/versioning and independent backup policy. OneDrive synchronization alone is not a database backup.

Restore procedure: stop the scheduled task and all manual server processes; preserve the current live database directory for rollback; copy one known-good backup to a fresh live directory as office.sqlite (do not copy old WAL/SHM files); point the private config at that new path; start the server and test from one app. Restoring history may rewind revisions: **export all clients' drafts, close all clients, and clear their office working copies/drafts before reconnecting** (Windows app data/localStorage, using Electron developer tools under administrator guidance). Review exported pending work manually; never blindly replay pre-restore drafts. Check attachments separately. Keep the old directory until validation is complete.

Update procedure: export pending work and save all, stop the server task, make an extra consistent backup while no server is running, preserve private config/data, replace the portable program folder and app installers, restart the task, test connection and sample content/media, then reconnect the remaining apps. This first schema has no destructive migrations. Future schema changes need a versioned migration and rollback plan.

## Two-computer release acceptance checklist

Use disposable office data and two separate Windows app profiles with different OneDrive root paths. These checks require a real network/OneDrive environment; automated tests cannot certify them.

- [ ] Initialize from computer A after exporting backup. Repeat initialization: no duplicates, populated server refuses it. Connect B with old standalone content: no automatic upload. Export B for review.
- [ ] Existing software editor Save and delete; tree form add/edit/delete; tutorial titles/sections/steps/images/video/links; timeline sectors and links. Verify B sees each committed change without navigation resets.
- [ ] Save all includes valid open editors. Leave a required field or URL incomplete: retain text across restart, identify it as local only, still save other valid editors. Cancel/Discard an unsaved draft; repeat after confirmed autosave and verify clear communication.
- [ ] Type without clicking Save; wait about 60 seconds. Check server confirmation time and B's content. Make another edit during a deliberately delayed save; verify it remains pending and saves next cycle. Repeated manual clicks/autosave must not create duplicate nodes.
- [ ] A and B edit different resources/nodes; both save. Both edit the same record: conflict preserves both versions. Review and test each conflict resolution. Repeat for deletions, child creation, ancestor deletion, sibling ordering and moves; no cycles/orphans/partial trees.
- [ ] Disconnect A, edit and restart it, then reconnect. Confirm retained draft/pending operations, revision checks, no whole-app overwrite, no silent standalone switch. Simulate a lost commit response and retry: one logical creation only.
- [ ] Wrong token, invalid TLS certificate, malformed request, server disk full/read-only DB: clear failure and no success time; work retained. Correct the fault and retry.
- [ ] Import same bytes under two filenames: reuse reference. Same filename/different bytes: distinct files. Verify all files remain under OneDrive. Attempt path traversal/reparse escape: rejected. Import on A, open on B while syncing, use Retry. Mark a file online-only and test delayed hydration/offline behavior, then remove it entirely and verify distinct missing message. Test image display, seek/play/pause video and existing standalone playback.
- [ ] Reboot server; scheduled task starts, private-network firewall works, public-network access blocked. Close Electron on server: other apps still work.
- [ ] Verify hourly backup/retention. Restore to a fresh live directory following the procedure; reconnect clean clients, compare content and attachments, review exported drafts.

## Developer guide

`src/shared/office.ts` is the record/operation contract and server validation. `src/server/database/store.ts` owns every SQLite call and transaction. The HTTPS server exposes authenticated snapshot, commit and SSE endpoints. Notifications are refresh hints; reconnect and periodic pulls retrieve authoritative records, including tombstones. Snapshot cursors are monotonic, and slower responses cannot rewind a newer client snapshot.

Renderer features use the single `OfficeClient` in `data/officeClient.ts`. Add a record kind with validation and projection functions; stage a before/after record diff and call `save()` for manual Save. Related changes belong in one operation group; extend grouping when introducing a new multi-record invariant. Never send a whole tree to replace server data. Use `useDraft` to preserve editor values and opening revisions, `withBase` to stage against those revisions, and `useEditorSave` to register open-editor collection. Autosave must validate without closing the editor; manual Cancel calls `clearDraft`. Await confirmation for success reporting. Use renderer state for personal UI controls.

Use `window.api.content.importImage/importVideo` and `SharedImage/SharedVideo` for attachments. Main-process import hashes and copies within the configured OneDrive folder, protocols enforce filename validation and real-path containment, and media checks hydrate in place. Do not implement another cache or store full paths in shared records. Main-process IPC is restricted to the app's main frame; credentials remain in the main process and are encrypted at rest. Protect app data with Windows account permissions.

Limitations: this is a small-office design, using full record snapshots for refresh and retained operation receipts (including their committed snapshot) for durable idempotency. Traffic and receipt storage grow with the dataset; add cursor-paginated changes and a safe receipt archival policy before large deployments. There is one shared office token, no per-user audit/roles, and no automatic conflict merge. Branch code can be built and tested locally, but the real two-computer/OneDrive/reboot checklist must be completed by the office before production rollout.

### Automated verification commands

`npm.cmd run test:office` covers SQLite transactions/revisions, graph conflicts, migration guards, idempotent retries, restart queues, edits during saving, write failures, backups/restoration, media deduplication, and a real HTTPS/SSE server restart. The TLS test uses OpenSSL (Git for Windows includes it); override its path with WHITE_WASH_OPENSSL if needed. Its certificates and database are generated in a temporary directory and removed.

`npm.cmd run test:office:ui` runs a hidden Electron window against real SQLite through a test IPC transport. It exercises Save all, incomplete forms, the real 60-second autosave, remote refresh with an open editor, conflict review/resolution, and offline restart/retry. Allow about 70 seconds. `node tests/contentEditor.electron.cjs` (after build) exercises the existing standalone tree/resource editors and real image/video playback, including seeking; it generates a disposable video if the optional local fixture is absent. `node --test tests/radialGeometry.test.cjs` and `node tests/radialMenu.electron.cjs` cover existing menu behavior. Live two-computer OneDrive hydration, firewall, startup scheduling, and power settings still need the checklist above.

### Verification record ? 2026-12-01

Verified on branch `office-sync` with Node 26.13.1 and Electron 44:

- TypeScript checks and production Electron build passed.
- ESLint passed with zero warnings.
- Nine sync/database/media/HTTPS tests passed, including restart catch-up, SSE, write rejection, online backup/restore, and creation-baseline conflicts.
- The hidden office renderer test passed with the real 60-second autosave timer, conflict review/resolution, open-editor preservation, offline restart and retry against SQLite.
- The existing content-editor Electron test passed, including real image display and video seeking/playback; its intentional invalid-save rejection is expected output.
- The full existing Electron menu test passed; its mock now includes office settings and media checks, and pointer aiming waits for moving canvas targets.
- Four radial geometry tests passed.
- The portable server was built locally with node.exe and NODE-LICENSE.txt. No office credentials, live office dataset, or OneDrive collection were initialized by these tests.

The physical two-computer acceptance checklist remains to be performed on the office network. In particular, this environment cannot certify OneDrive's online-only hydration behavior, office certificate installation, Windows Firewall scope, reboot scheduling, or power policy.

### Connection troubleshooting and native TLS regression — 2026-12-02

Changes remain on `office-sync`. The office main process now uses one isolated Electron native network session for JSON saves and SSE. It disables cookies/cache and rejects redirects so a redirect cannot forward the office token. Certificate verification stays enabled and uses Windows trust. This fixes a reproduced failure where the same Windows-trusted self-signed server certificate succeeded in ordinary Node but failed in Electron's Node HTTPS implementation. No server configuration, live content, private keys, or existing client drafts need to be replaced for this update. Fully close the app before updating it on each computer.

Run `npm.cmd run test:office:network` on Windows with OpenSSL available (Git for Windows supplies it; WHITE_WASH_OPENSSL can override the path). The hidden Electron test covers authentication, JSON POST, UTF-8, redirect rejection, interrupted/malformed responses, the real 15-second timeout, persistent SSE reconnection/cancellation, and rejection of an untrusted self-signed certificate. It never changes Windows trust stores. To also test an existing trusted office server, set WHITE_WASH_OFFICE_URL to its HTTPS address; the test sends an empty credential and expects HTTP 401, confirming TLS/network access without accessing office content or secrets.

Connection errors now distinguish certificate validation, refused connections, unknown server names, timeouts, and other Chromium network errors. Readiness in the server console confirms listening, not connectivity from another computer. Test from the server first and then from a second computer; confirm the Private-network inbound firewall rule for the packaged node.exe, TCP 47831, remote scope LocalSubnet. A successful local check cannot certify the second computer's network or certificate installation.
