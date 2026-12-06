# project-white-wash

An Electron application with React and TypeScript
A local Windows 11 application for Tech Office
training, resources, and transfer planning.

## Media storage

Development and installed builds use the same OneDrive media library:

```text
%USERPROFILE%\OneDrive - Church of Jesus Christ\Korea Seoul South Mission - 서울 남 선교부 B_Hive\5 Tech & Social Media Specialist\Project White Wash Media
```

Images imported through any tutorial or timeline editor are copied to `images/App-content/`;
videos are copied to `videos/App-content/`. Saved attachments contain relative references
such as `App-content/example.png`. Playback reads from this library directly. There is no
project-local media folder or bundled-media fallback. The Media Repository page is currently
a placeholder on this branch.

Set `WHITE_WASH_MEDIA_ROOT` before starting the app to use another local library location
(including an isolated test folder). The default follows the current Windows user's home folder.

On first loading existing content after this change, tutorials with image/video attachments
are deleted. Tree tutorials/timelines with attachments are cleared while retaining the nodes
and their children. Text-only content and software records are retained. Separate migration
markers in the content JSON and tree local storage ensure newly imported content survives
subsequent launches. Tree cleanup runs when Tree of Wisdom is opened.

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
