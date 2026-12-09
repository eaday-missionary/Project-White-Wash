# project-white-wash

An Electron application with React and TypeScript
A local Windows 11 application for Tech Office
training, resources, and transfer planning.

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

Route Planner has two sections: **Route connectivity** manages stations and connections, and **Area routes** assigns the stations each area may use. Every connection applies in both directions, including walking transfers. Add, edit, and delete stations, connections, and areas; station names can change without breaking their assignments. Deleting a station removes its connections and area assignments. Areas left without stations are marked for review. Starting area assignments are suggestions to review, and no onward connections are assumed. Stations are managed manually or imported from a saved route file. These records define the planning network; automatic routing and ticket generation will be added later.

In office mode, planner edits use the shared server, Save all, autosave, and existing conflict handling. Run the updated server build to accept the new planner records. Standalone workbook and ticket schedules stay separate on the current computer; Route Planner records carry their local changes into office mode as described below. Ticket placeholders reflect workbook and schedule changes; itinerary generation is reserved for a future update.

After `npm.cmd run build`, run `node tests/transferPlanner.electron.cjs` for the hidden Electron planner UI checks.

Route connections are grouped into **Intercity Bus Terminal**, **Train Station**, **Subway Station**, and **Within Walking/Bus Distance**. A route's saved name preserves its original text and separator (`-`, `#`, `+`, or `=`). The supplied route list is saved in `data/route-planner-connections.json`, with its original lines in `data/route-connections.txt`. Neither file is bundled as a default or loaded automatically. **Import routes** merges a chosen JSON file into ordinary editable planner records, preserving exact station names and avoiding duplicate connections. **Export routes** saves the current stations and connections as a portable file.

Route Planner keeps a local `route-planner-records.json` file in the app's user-data folder, plus its browser draft cache. Standalone route edits carry a durable pending queue into office mode and sync automatically once the office is available and Route Planner has loaded. Shared edits retain their original revision for conflict checks; a newer office edit is not silently overwritten. Office snapshots and acknowledged saves are mirrored locally, including deletions. Station, connection and area records all use this storage path. When switching offices, pending edits from a different office require review instead of automatic upload.

**Add station** opens a searchable directory picker for intercity buses, express buses and trains. Only a selected directory entry can be added; its official name, source ID and URL are saved with the station. The directory is never bulk-added. Station names and types are read-only in the station editor to preserve these links; notes remain editable. Existing subway stations are retained, but new subway entries await a supported subway directory.

For an explicit one-time import on the server computer, build the server and preview with `node scripts/import-route-planner.cjs data/route-planner-connections.json C:\WhiteWashConfig\office-config.json`. Add `--apply` to back up and save through the office record transaction. For a standalone profile use `node scripts/import-route-planner.cjs data/route-planner-connections.json --local-profile "C:\path\to\app-profile" --apply`. Restart the app after a profile-file import. These tools do not install defaults or run on startup.
