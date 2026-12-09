// Route data conversion utility; the input list is never bundled into the app.
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const [input, output] = process.argv.slice(2)
if (!input || !output)
  throw Error('Usage: node scripts/convert-route-list.cjs input.txt output.json')
const methods = { '-': 'intercity', '#': 'train', '+': 'subway', '=': 'walk' }
const stations = new Map()
const connections = []
for (const name of fs
  .readFileSync(input, 'utf8')
  .replace(/^\uFEFF/, '')
  .split(/\r?\n/)
  .filter((line) => line.trim())) {
  const match = /^([^-#+=]+)([-#+=])([^-#+=]+)$/.exec(name)
  if (!match) throw Error('Cannot parse route: ' + name)
  const [, origin, symbol, destination] = match
  for (const terminal of [origin, destination]) {
    if (!stations.has(terminal))
      stations.set(terminal, {
        id: `initial-${terminal}`,
        name: terminal,
        mode: terminal.endsWith('역') ? (symbol === '#' ? 'train' : 'subway') : 'intercity',
        notes: ''
      })
    // A physical station can be used by multiple route categories.
    if (symbol === '#') stations.get(terminal).mode = 'train'
  }
  connections.push({
    id: randomUUID(),
    name,
    origin: stations.get(origin).id,
    destination: stations.get(destination).id,
    method: methods[symbol],
    bidirectional: true,
    minutes: null,
    notes: ''
  })
}
fs.writeFileSync(
  output,
  JSON.stringify(
    {
      format: 'white-wash-route-planner',
      version: 1,
      stations: [...stations.values()],
      connections
    },
    null,
    2
  ) + '\n'
)
console.log(
  JSON.stringify({
    stations: stations.size,
    connections: connections.length,
    sections: Object.fromEntries(
      Object.values(methods).map((method) => [
        method,
        connections.filter((c) => c.method === method).length
      ])
    )
  })
)
