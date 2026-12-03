const fs = require('node:fs')
const path = require('node:path')
fs.writeFileSync('out-server/package.json', JSON.stringify({ type: 'module' }))
fs.mkdirSync('office-server', { recursive: true })
fs.cpSync('out-server', 'office-server/app', { recursive: true })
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
console.log(
  'Portable server prepared in office-server. Distribute the entire folder with the Node runtime license.'
)
