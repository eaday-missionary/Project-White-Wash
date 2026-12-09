/* eslint-disable @typescript-eslint/no-require-imports -- Optional live provider check. */
const assert = require('node:assert/strict')
const path = require('node:path')
;(async () => {
  const { AsamaruTransport } = await import('../out-server/server/asamaru.js')
  const api = new AsamaruTransport(path.resolve('local-data/transport-live-cache'))
  for (const [provider, from, to] of [
    ['intercity', '전주시외버스공용터미널', '군산시외버스터미널'],
    ['express', '전주고속버스터미널', '센트럴시티터미널'],
    ['train', '전주역', '수원역']
  ]) {
    const stations = await api.stations(provider)
    const origin = stations.find((s) => s.name.startsWith(from))
    const destination = stations.find((s) => s.name.startsWith(to))
    assert.ok(origin && destination, `${provider}: terminal discovery failed`)
    const result = await api.search({ provider, origin: origin.id, destination: destination.id })
    assert.ok(
      result.departures.length,
      `${provider}: expected a published timetable for the sample route`
    )
    console.log(
      JSON.stringify({
        provider,
        terminals: stations.length,
        route: `${origin.name} → ${destination.name}`,
        departures: result.departures.length,
        classes: [...new Set(result.departures.map((d) => d.service))],
        updated: result.sourceUpdatedAt,
        first: result.departures[0],
        last: result.departures.at(-1)
      })
    )
  }
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
