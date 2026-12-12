/* eslint-disable @typescript-eslint/no-require-imports -- Node integration tests for the filesystem boundary. */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { test } = require('node:test')
const ts = require('typescript')
require.extensions['.ts'] = (mod, filename) =>
  mod._compile(
    ts.transpileModule(require('node:fs').readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText,
    filename
  )
const {
  listRepository,
  repositoryPath,
  createRepositoryFolder,
  copyRepositoryFile,
  resolveRepositoryRoot,
  renameRepositoryEntry,
  repositoryCollections
} = require('../src/main/mediaRepositoryFiles.ts')

test('default repository resolves under each user’s OneDrive; custom roots remain configurable', () => {
  const home = path.join(os.tmpdir(), 'Another user')
  const drive = path.join(home, 'Organization OneDrive')
  const { defaultMediaFolder } = require('../src/shared/office.ts')
  const sharedPath = defaultMediaFolder.split('OneDrive - Church of Jesus Christ\\')[1]
  assert.equal(resolveRepositoryRoot(defaultMediaFolder, home, drive), path.join(drive, sharedPath))
  assert.equal(
    resolveRepositoryRoot('', home),
    path.join(home, 'OneDrive - Church of Jesus Christ', sharedPath)
  )
  assert.equal(resolveRepositoryRoot('D:\\Shared Media', home, drive), 'D:\\Shared Media')
})

test('repository uses real folders, filters Temp and unsupported files, and imports without overwriting', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'white-wash-repository-'))
  try {
    await fs.mkdir(path.join(root, 'images'))
    await fs.mkdir(path.join(root, 'videos'))
    await fs.mkdir(path.join(root, 'images', 'Temp'))
    await fs.writeFile(path.join(root, 'images', 'notes.txt'), 'not media')
    await fs.writeFile(path.join(root, 'original.png'), 'original bytes')
    const location = { kind: 'images', folders: [] }
    await createRepositoryFolder(root, location, 'Mission events')
    const nested = { kind: 'images', folders: ['Mission events'] }
    await copyRepositoryFile(root, nested, path.join(root, 'original.png'))
    await fs.writeFile(path.join(root, 'original.png'), 'different bytes')
    await copyRepositoryFile(root, nested, path.join(root, 'original.png'))
    assert.equal(
      await fs.readFile(path.join(root, 'images/Mission events/original.png'), 'utf8'),
      'original bytes'
    )
    assert.equal(
      await fs.readFile(path.join(root, 'images/Mission events/original (1).png'), 'utf8'),
      'different bytes'
    )
    assert.deepEqual(await listRepository(root, location), [
      { name: 'Mission events', type: 'folder' }
    ])
    assert.equal((await listRepository(root, nested)).length, 2)
    await renameRepositoryEntry(root, nested, { name: 'original.png', type: 'file' }, 'renamed.png')
    assert.equal(
      await fs.readFile(path.join(root, 'images/Mission events/renamed.png'), 'utf8'),
      'original bytes'
    )
    await assert.rejects(
      renameRepositoryEntry(root, nested, { name: 'renamed.png', type: 'file' }, 'original (1).png')
    )
    await assert.rejects(
      renameRepositoryEntry(root, nested, { name: 'renamed.png', type: 'file' }, '../escape.png')
    )
    await assert.rejects(createRepositoryFolder(root, location, 'Mission events'))
    for (const name of ['temp', 'TEMP', '..', '../outside', 'trailing.', 'CON', ' a', 'a/b'])
      await assert.rejects(createRepositoryFolder(root, location, name))
    await assert.rejects(repositoryPath(root, { kind: 'temp', folders: [] }))
    await assert.rejects(repositoryPath(root, { kind: 'images', folders: ['..', 'videos'] }))
    await assert.rejects(repositoryPath(root, { kind: 'images', folders: ['Temp'] }))
    await assert.rejects(
      copyRepositoryFile(root, { kind: 'videos', folders: [] }, path.join(root, 'original.png'))
    )
    await fs.mkdir(path.join(root, 'outside'))
    await fs.symlink(path.join(root, 'outside'), path.join(root, 'images', 'Escape'), 'junction')
    await assert.rejects(repositoryPath(root, { kind: 'images', folders: ['Escape'] }))
    assert.equal(
      (await listRepository(root, location)).some((e) => e.name === 'Escape'),
      false
    )
    await renameRepositoryEntry(
      root,
      location,
      { name: 'Mission events', type: 'folder' },
      'Events renamed'
    )
    await renameRepositoryEntry(root, location, undefined, 'Photo library')
    assert.equal((await repositoryCollections(root)).images, 'Photo library')
    assert.equal((await listRepository(root, location))[0].name, 'Events renamed')
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
