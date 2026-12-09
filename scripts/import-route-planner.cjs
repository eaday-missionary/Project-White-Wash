// Explicit one-time route data import using the normal record save transaction.
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { pathToFileURL } = require('node:url')

async function main() {
  const args = process.argv.slice(2)
  const [filePath, configPath] = args
  const local = configPath === '--local-profile'
  const profile = local ? args[2] : null
  const apply = args[local ? 3 : 2]
  const mirrorProfile = !local && args[3] === '--local-profile' ? args[4] : null
  if (!filePath || !configPath || (apply && apply !== '--apply'))
    throw Error(
      'Usage: node scripts/import-route-planner.cjs routes.json absolute-office-config.json [--apply]'
    )
  const { parseRouteFile, parseRouteCache, routeFileRecords } = await import(
    pathToFileURL(path.resolve('out-server/shared/routeFile.js')).href
  )
  const { OfficeDatabase } = await import(
    pathToFileURL(path.resolve('out-server/server/database/store.js')).href
  )
  const file = parseRouteFile(JSON.parse(fs.readFileSync(filePath, 'utf8')))
  function saveOfficeMirror(snapshot) {
    if (!mirrorProfile) return
    const filename = path.join(mirrorProfile, 'route-planner-records.json')
    const cache = {
      version: 1,
      records: snapshot.records.filter((record) => record.kind.startsWith('route-')),
      pending: [],
      officeId: snapshot.officeId,
      savedAt: Date.now()
    }
    parseRouteCache(cache)
    fs.mkdirSync(mirrorProfile, { recursive: true })
    if (fs.existsSync(filename)) fs.copyFileSync(filename, filename + `.${Date.now()}.bak`)
    fs.writeFileSync(filename + '.tmp', JSON.stringify(cache, null, 2) + '\n')
    fs.renameSync(filename + '.tmp', filename)
    console.log(
      JSON.stringify({
        savedLocalRecords: cache.records.length,
        queuedForOffice: 0,
        file: filename
      })
    )
  }
  if (mirrorProfile) {
    if (!path.isAbsolute(mirrorProfile)) throw Error('Supply an absolute local app profile path.')
    const filename = path.join(mirrorProfile, 'route-planner-records.json')
    if (
      fs.existsSync(filename) &&
      parseRouteCache(JSON.parse(fs.readFileSync(filename, 'utf8'))).pending.length
    )
      throw Error(
        'Local route edits are pending. Sync or review them before replacing the local office mirror.'
      )
  }
  if (local) {
    if (!profile || !path.isAbsolute(profile))
      throw Error('Supply an absolute local app profile path.')
    const filename = path.join(profile, 'route-planner-records.json')
    const cache = fs.existsSync(filename)
      ? parseRouteCache(JSON.parse(fs.readFileSync(filename, 'utf8')))
      : { version: 1, records: [], pending: [], officeId: '', savedAt: 0 }
    const added = routeFileRecords(file, cache.records)
    console.log(
      JSON.stringify({
        action: apply ? 'apply-local' : 'preview-local',
        stationsInFile: file.stations.length,
        connectionsInFile: file.connections.length,
        recordsToSave: added.length
      })
    )
    if (!apply || !added.length) return
    const pending = new Map(cache.pending.map((change) => [change.id, change]))
    for (const record of added)
      pending.set(record.id, {
        id: record.id,
        kind: record.kind,
        value: record.value,
        base:
          pending.get(record.id)?.base ??
          cache.records.find((existing) => existing.id === record.id)?.revision ??
          0
      })
    const saved = {
      ...cache,
      savedAt: Date.now(),
      records: [
        ...new Map([...cache.records, ...added].map((record) => [record.id, record])).values()
      ],
      pending: [...pending.values()]
    }
    parseRouteCache(saved)
    fs.mkdirSync(profile, { recursive: true })
    if (fs.existsSync(filename)) fs.copyFileSync(filename, filename + `.${Date.now()}.bak`)
    fs.writeFileSync(filename + '.tmp', JSON.stringify(saved, null, 2) + '\n')
    fs.renameSync(filename + '.tmp', filename)
    console.log(
      JSON.stringify({
        savedLocalRecords: added.length,
        queuedForOffice: saved.pending.length,
        file: filename
      })
    )
    return
  }
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'))
  // Use the same record validation, revisions, receipt and SQLite transaction as a manual save.
  const db = new OfficeDatabase(config.database)
  try {
    const snapshot = db.snapshot()
    const records = routeFileRecords(file, snapshot.records)
    console.log(
      JSON.stringify({
        action: apply ? 'apply' : 'preview',
        stationsInFile: file.stations.length,
        connectionsInFile: file.connections.length,
        recordsToSave: records.length,
        officeRevision: snapshot.cursor
      })
    )
    if (!apply) return
    if (!records.length) {
      saveOfficeMirror(snapshot)
      return
    }
    // Keep a separate pre-import backup without pruning existing backups.
    const { backup } = require('node:sqlite')
    fs.mkdirSync(config.backups, { recursive: true })
    const backupPath = path.join(config.backups, `before-route-import-${Date.now()}.sqlite`)
    await backup(db.db, backupPath)
    const result = db.commit({
      id: randomUUID(),
      changes: records.map((record) => ({
        id: record.id,
        kind: record.kind,
        value: record.value,
        base: snapshot.records.find((existing) => existing.id === record.id)?.revision ?? 0
      }))
    })
    if (result.status !== 200)
      throw Error(`Import rejected (${result.status}); no records changed.`)
    const saved = db.snapshot()
    console.log(
      JSON.stringify({
        savedRecords: records.length,
        officeRevision: saved.cursor,
        backup: backupPath,
        savedConnections: saved.records.filter((r) => r.kind === 'route-connection' && r.value)
          .length
      })
    )
    saveOfficeMirror(saved)
  } finally {
    db.db.close()
  }
}
main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
