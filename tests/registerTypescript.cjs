/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Isolated test process. */
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const resolveModule = Module._resolveFilename
Module._resolveFilename = function (request, parent, ...rest) {
  if (request.startsWith('.') && request.endsWith('.js') && parent) {
    const candidate = path.resolve(path.dirname(parent.filename), request.replace(/\.js$/, '.ts'))
    if (fs.existsSync(candidate)) request = candidate
  }
  return resolveModule.call(this, request, parent, ...rest)
}
require.extensions['.ts'] = (loaded, filename) => {
  const compiled = require('typescript').transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { target: 9, module: 1, esModuleInterop: true }
  }).outputText
  loaded._compile(compiled, filename)
}
