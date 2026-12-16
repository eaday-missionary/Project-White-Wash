# project-white-wash

An Electron application with React and TypeScript
A local Windows 11 application for Tech Office
training, resources, and transfer planning.

## Windows updates and recovery

For versions through 1.0.2, save your work, close the app and run the 1.0.3 or newer
setup executable once over the existing installation under the same Windows account.
Keep the existing app installed. The installed app checks GitHub at startup and
every six hours. Use **Updates** beside **Office settings** to check manually,
read release notes and download. Finish editing, resolve outstanding saves,
close settings and return to the Dashboard to choose **Restart and update**.
In office mode reconnect to the same compatible server first. The server is
maintained separately. Earlier servers without a protocol field use protocol 1.

**Updates → Open backups** opens `%APPDATA%\Project White Wash\update-backups`.
Keep these folders private. They include local records, drafts, legacy media
and settings that may contain a Windows-encrypted credential. Back up OneDrive
and the office database separately. Backups stay on this computer until manually
removed. Leave room for two copies of local data per upgrade.

- Before installation the app saves a logical `local-storage.json` snapshot.
- The first packaged launch of a different version copies the closed
  `Local Storage` directory before migrating the profile. A failed backup
  blocks migration. Ignore incomplete folders ending in `.partial`.
- To recover on the same account, close White Wash, make a separate copy of
  the current profile and select a complete `before-start` backup using
  `backup.json`. Restore its profile files and folders into a fresh profile
  at the original path. Replace the entire Local Storage folder as a unit.
  Leave out backup.json. Start a compatible app version and review your records
  before editing. A pre-install JSON export is for record recovery and cannot
  be substituted for a LevelDB directory.

### Publishing a Windows update

Keep the app ID, product name and executable name stable. Increase the package
version with `npm version patch --no-git-tag-version`, run `npm run test:updates`
and `npm run test:office`, commit and push. Build using `npm run build:win`.
Create a stable GitHub release tagged `vX.Y.Z` at that commit with release notes.
Attach the matching setup EXE, its .blockmap and latest.yml from the same build
before publishing as latest. Never attach profile data. The integration test
uses a temporary profile and local feed and intercepts the installer launch.

## Media storage

Development and installed builds use the same OneDrive media library:

```text
%USERPROFILE%\OneDrive - Church of Jesus Christ\Korea Seoul South Mission - 서울 남 선교부 B_Hive\5 Tech & Social Media Specialist\Project White Wash Media
```

Images imported through any tutorial or timeline editor are copied to `images/App-content/`;
videos are copied to `videos/App-content/`. Saved attachments contain relative references
such as `App-content/example.png`. New files use content hashes to avoid overwriting different
files with the same name; identical imports reuse existing media. Playback reads from this
library directly. The Media Repository page from main remains available.

Set `WHITE_WASH_MEDIA_ROOT` before starting the app to use another local library location
(including an isolated test folder). Both modes use the selected library. The default follows the current user's OneDrive folder.

Existing tutorials and tree information are retained. The tree uses the application's shared
save flow in office mode and local storage in standalone mode. Existing filename references
and `App-content/` references are supported; their files must be present in the selected library.

On **The Web**, hover over a node and click its information icon to attach text, images,
videos, links, and files using the Tree of Wisdom information dialog. Click the same icon
to read, edit, or delete attached information. Web nodes have no tutorial format.
Information saves with the web graph in office mode; standalone web edits remain in the
current app session. Information edits preserve the camera and rendered canvas.

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ npm install
```

### Development

```bash
$ npm run dev
```

### Build

```bash
# For windows
$ npm run build:win

# For macOS
$ npm run build:mac

# For Linux
$ npm run build:linux
```

## Office shared storage

See [Windows office setup, migration, recovery, acceptance tests and developer guide](docs/office-sync.md). Build the independent portable server with `npm.cmd run build:server`; run automated sync tests with `npm.cmd run test:office`. Standalone mode remains available.

## Transfer Planner

Open Transfer Planner from the dashboard or sidebar. The four diagonal menu bars open the missionary workbook, Route Planner, ticket schedules, and ticket generator workspace. Workbook cells are editable, with controls for adding/deleting missionaries and adding custom columns. Schedule services support bus, train, and subway routes with multiple departure/arrival times.

Route Planner has two sections: **Route connectivity** manages stations and connections, and **Area routes** assigns the stations each area may use. Every connection applies in both directions, including walking transfers. Add, edit, and delete stations, connections, and areas. Deleting a station removes its connections and area assignments. Areas left without stations are marked for review. Starting area assignments are suggestions to review, and no onward connections are assumed. These records define the network used by the ticket generator.

New offices and standalone workspaces include 57 terminals and stations, 143 connections and 28 areas. The first route edit saves the complete network. Existing route libraries keep their saved entries and deletions. Other content starts empty. Skip initialization unless you intend to import local data. In office mode the workbook, schedules, route network and generated tickets share Save all, autosave and conflict handling. General and Trainer settings stay local. Run the updated server build to accept the new `planner-tickets` records. Standalone workbook, schedules, and generated tickets stay on the current computer; Route Planner records carry their local changes into office mode as described below.

In the workbook, enter companion names exactly as they appear in the workbook (separate two companions with commas). The optional **Preferred departure range** defaults to 08:30–19:00 and applies to every bus/train departure, not arrival. **Generate tickets** searches area-access stations and bidirectional connections, prioritizing fewest legs, then buses, subways, and trains across mixed transportation. Up to three alternatives can be selected per missionary; changing plans updates all companion and waiting notes. Each scheduled leg uses the existing Asamaru scraper, with a 30-minute connection buffer. Subway/walking legs require a saved duration for a complete timeline. Tickets include drop-off instructions, off-vehicle overlaps, companion pickups, and review notes for unresolved timing or names. The second current companion column supports trios. Trainers have editable arrival deadlines, training location, and training end time beneath the workbook. Entire stationary companionships receive `화이팅!`. Changes to workbook or route inputs mark saved tickets out of date until regenerated. See [ticket planning details](docs/ticket-generation.md).

After `npm.cmd run build`, run `node tests/transferPlanner.electron.cjs` for the hidden Electron planner UI checks.

Route connections are grouped into **Intercity Bus Terminal**, **Train Station**, **Subway Station**, and **Within Walking/Bus Distance**. A route's saved name preserves its original text and separator (`-`, `#`, `+`, or `=`). Older installations may have a local export in `data/route-planner-connections.json`, with its original lines in `data/route-connections.txt`. Neither file is bundled as a default or loaded automatically. **Import routes** merges a chosen JSON file into ordinary editable planner records, preserving exact station names and avoiding duplicate connections. **Export routes** saves the current stations and connections as a portable file.

Route Planner keeps a local `route-planner-records.json` file in the app's user-data folder, plus its browser draft cache. Standalone edits to a previously linked network resume syncing with that same office. Unlinked local networks require explicit export and import. Shared edits retain their original revision for conflict checks; a newer office edit is not silently overwritten. Office snapshots and acknowledged saves are mirrored locally, including deletions. Station, connection and area records all use this storage path. When switching offices, pending edits from a different office require review instead of automatic upload.

**Add station** opens a searchable directory picker for intercity buses, express buses and trains. Only a selected directory entry can be added; its official name, source ID and URL are saved with the station. The directory is never bulk-added. Station names and types are read-only in the station editor to preserve these links; notes remain editable. Subway stops can be selected from a local directory.

For an explicit one-time import on the server computer, build the server and preview with `node scripts/import-route-planner.cjs data/route-planner-connections.json C:\WhiteWashConfig\office-config.json`. Add `--apply` to back up and save through the office record transaction. For a standalone profile use `node scripts/import-route-planner.cjs data/route-planner-connections.json --local-profile "C:\path\to\app-profile" --apply`. Restart the app after a profile-file import. These tools do not install defaults or run on startup.
