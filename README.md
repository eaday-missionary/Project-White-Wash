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

## The Web

Open **The Web** from the dashboard or sidebar. Start with a single node. Hover or click
any node for a nearby menu placed outside its projected outline, including its brush border. Its three icon controls are: edit, add a connected node, and delete. Edit opens
a name textbox and color picker; Enter saves and Escape cancels. Each node gets a stable
random color, which can be overridden in the editor. Clicking a node selects it, smoothly
zooms to its face, displays its label, and tints its white edge brushes to match its fill.
Left/right arrow keys and the translucent screen-edge buttons cycle the clicked node's
direct connections in a fixed circular order, returning to the original selected node
before starting the next cycle. Clicking another node starts a new ring.
Arrow keys inside the editor retain normal text/color input behavior.
Deleting a junction reconnects its neighbors so other topics remain in one shared web.
Deleting the last node exposes **Create starting node**. There are no nested pages.
Edits survive page navigation during the current app session, and are not saved to disk.

Drag empty space to orbit, scroll to zoom, and right-drag to pan. Hold and drag a node
to reposition it in the camera-facing plane; connected curves follow live. Release commits
the placement without rebuilding the canvas, flashing, refocusing, or moving the camera. Overlapping placements are blocked.
Visible soft dust and sparse, fading brush-image streaks rendered in two instanced batches add depth to the black void; reduced-motion
settings freeze atmospheric movement. **Reset View** selects and zooms in on the
starting node (or the first remaining node if it was deleted). Adding or deleting topics preserves the camera position, orientation, pan,
and zoom. Existing topic positions stay fixed.
New topics appear 600-1600 scene units from their source, with at least 600 units between
centers. New nodes keep a fixed random roll while their initial attachment faces the creator.
Neighbor bearings determine circle attachments and guide polygon corner assignments.
Nodes with zero, one, or two connections are circles. Higher degrees use regular polygons
with equal edges and evenly spaced corners: three connections form an equilateral triangle,
four a square, five a pentagon, six a hexagon, and so on. Shapes use no random sampling,
concavity, or corner-angle constraints. Their 3D orientations remain varied.
Thread ownership remains one corner per connection; triangulated fills respect the silhouette. Nodes have large 50%-opacity colored fills,
bold white brush-stroke outlines when unselected, and independently pulsing edge halos. There are no
interior chords.

The isolated `src/renderer/src/components/KnowledgeWeb/` component keeps graph mutations,
node geometry, thread routing, and rendering separate. A bounded ngraph worker handles
layout; authored positions are pinned so edits do not reorganize existing topics.
Connections leave each attachment in the node's plane and follow smooth curves around
conservative node bounds. Broad cubic Bezier arcs distribute bends along the stroke;
obstructed routes use rounded joins. Connections and node edges use the ten original
`program_media/brush1.png` through
`brush10.png` images, packed into a shared GPU texture atlas. Narrow, elongated image strips
bend along each path and overlap in three layers. Each stamp has its own fixed random
rotation around the path's forward axis, image, width, length, and opacity. Parallel
transport keeps each strip aligned to the 3D curve without arbitrary orientation flips.
Thread image stamps are hidden at rest. Hovering a node reveals brushes outwards along
all its direct connections, starting at the hovered endpoint; leaving clears that paint.
Node outlines and hovering thread paint use fixed world-space widths, so both shrink
naturally when zooming out. Thread paint uses narrow strokes, and its outward reveal
runs at four times the original speed. Thread center lines use 100% opacity and smooth,
seeded width variation from 2.2 to 6.4 pixels, with traveling pulse halos. Batched triangle
ribbons support this width variation on Windows. Node outline brushes remain enabled at
100% opacity, with randomized widths. White image pixels supply paint coverage; transparent and black pixels leave no card
background. A visibility search checks every middle segment against every node. Three.js
batches the painted ribbons. Independent 2.8-6 second cycles send localized light packets
along each thread at
constant arc-length speed, with randomized offsets, directions, strengths, and quiet
intervals. The glow follows the moving packet along the curved strokes. No postprocessing bloom is used.

Validation: `npm run build`, `npm run lint`, and `node tests/knowledgeWeb.electron.cjs`.
The Electron test checks editing, visible brightness changes, camera input, resizing,
context disposal, and remounting. Run
`node --experimental-strip-types --test tests/webNodes.test.cjs tests/webEditing.test.cjs`
for geometry, picking, placement, graph mutations, thread routing, and disposal checks.
