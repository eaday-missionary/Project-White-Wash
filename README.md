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

Open Transfer Planner from the dashboard or sidebar. The three diagonal menu bars open the missionary workbook, ticket schedules, and ticket generator workspace. Workbook cells are editable, with controls for adding/deleting missionaries and adding custom columns. Schedule services support bus, train, and subway routes with multiple departure/arrival times.

In office mode, planner edits use the shared server, Save all, autosave, and existing conflict handling. Run the updated server build to accept the new planner records. Standalone planner data stays separate on the current computer. Ticket placeholders reflect workbook and schedule changes; itinerary generation is reserved for a future update.

After `npm.cmd run build`, run `node tests/transferPlanner.electron.cjs` for the hidden Electron planner UI checks.
