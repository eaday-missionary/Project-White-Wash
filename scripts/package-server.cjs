const fs = require('node:fs')
const path = require('node:path')
fs.writeFileSync('out-server/package.json', JSON.stringify({ type: 'module' }))
fs.mkdirSync('office-server', { recursive: true })
fs.cpSync('out-server', 'office-server/app', { recursive: true })
// Include the scraper's production dependency tree in the portable server.
// Resolve from each parent so nested dependency versions keep their original paths.
const copied = new Set()
function copyDependency(name, parent = process.cwd()) {
  let root = path.dirname(require.resolve(name, { paths: [parent] }))
  while (
    !fs.existsSync(path.join(root, 'package.json')) ||
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).name !== name
  ) {
    const next = path.dirname(root)
    if (next === root) throw Error('Could not locate runtime dependency: ' + name)
    root = next
  }
  if (copied.has(root)) return
  copied.add(root)
  const relative = path.relative(path.resolve('node_modules'), root)
  if (relative.startsWith('..') || path.isAbsolute(relative))
    throw Error('Dependency resolved outside node_modules.')
  fs.cpSync(root, path.join('office-server/app/node_modules', relative), { recursive: true })
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  for (const dependency of Object.keys(pkg.dependencies ?? {})) copyDependency(dependency, root)
}
copyDependency('cheerio')
copyDependency('robots-parser')
fs.copyFileSync(
  path.join(path.dirname(process.execPath), 'LICENSE'),
  path.join('office-server', 'NODE-LICENSE.txt')
)
fs.copyFileSync(
  process.execPath,
  path.join('office-server', process.platform === 'win32' ? 'node.exe' : 'node')
)
fs.writeFileSync(
  'office-server/Start-Office.cmd',
  '@echo off\r\n"%~dp0node.exe" "%~dp0app\\server\\index.js" "%~1"\r\n'
)
fs.copyFileSync('docs/office-sync.md', 'office-server/SETUP.md')
fs.copyFileSync('docs/transport-schedules.md', 'office-server/TRANSPORT-SCHEDULES.md')
console.log(
  'Portable server prepared in office-server. Distribute the entire folder with the Node runtime license.'
)
