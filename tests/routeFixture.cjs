// Synthetic network for import, formatting and scale tests. No local route files required.
const stations = Array.from({ length: 52 }, (_, i) => ({
  id: 'fixture-' + i,
  name: { 0: '안성종합', 25: '수원역', 26: '김제역', 38: '수지구청역' }[i] || 'Test ' + i,
  mode: i < 25 ? 'intercity' : i < 38 ? 'train' : 'subway',
  notes: ''
}))
const connections = []
const lines = []
function link(a, b, method, symbol) {
  const name = stations[a].name + symbol + stations[b].name
  lines.push(name)
  connections.push({
    id: 'connection-' + connections.length,
    origin: stations[a].id,
    destination: stations[b].id,
    method,
    name,
    bidirectional: true,
    minutes: null,
    notes: ''
  })
}
for (let i = 0; i < 97; i++)
  link(i % 25, ((i % 25) + 1 + Math.floor(i / 25)) % 25, 'intercity', '-')
for (let i = 0; i < 8; i++) link(25 + i, 26 + i, 'train', '#')
for (let i = 0; i < 21; i++) link(25 + (i % 2) * 2, 38 + Math.floor(i / 2), 'subway', '+')
for (let i = 0; i < 6; i++) link(i, 25 + i, 'walk', '=')
module.exports = {
  file: { format: 'white-wash-route-planner', version: 1, stations, connections },
  lines
}
