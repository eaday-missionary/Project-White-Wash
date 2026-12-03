/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Real Electron transport integration test. */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn, execFileSync } = require('node:child_process')
if (!process.versions.electron) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-network-'))
  const env = { ...process.env, WHITE_WASH_NETWORK_TEST: temp }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(require('electron'), [__filename], {
    env,
    stdio: 'inherit',
    windowsHide: true
  })
  child.on('exit', (code) => {
    if (path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep))
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    process.exitCode = code ?? 1
  })
} else {
  const { app } = require('electron')
  const assert = require('node:assert/strict')
  const { once } = require('node:events')
  const http = require('node:http')
  const https = require('node:https')
  const temp = process.env.WHITE_WASH_NETWORK_TEST
  app.setPath('userData', temp)
  setTimeout(() => app.exit(2), 60000).unref()
  const source = path.resolve(__dirname, '../src/main/officeNetwork.ts')
  const compiled = require('typescript').transpileModule(fs.readFileSync(source, 'utf8'), {
    compilerOptions: { target: 9, module: 1 }
  }).outputText
  const loaded = new (require('node:module').Module)(source, module)
  loaded.filename = source
  loaded.paths = module.paths
  loaded._compile(compiled, source)
  const { officeRequest, watchOffice } = loaded.exports
  const waitFor = async (predicate) => {
    const end = Date.now() + 9000
    while (!predicate()) {
      if (Date.now() > end) throw Error('Network condition timed out')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }
  app.whenReady().then(async () => {
    let stop = () => {}
    let insecure
    let leaked = 0
    let streams = 0
    let notifications = 0
    let received
    const server = http.createServer(async (req, res) => {
      if (req.url === '/leaked') leaked++
      if (req.headers.authorization !== 'Bearer test-office-token') {
        res.writeHead(401)
        res.end(JSON.stringify({ message: 'Not authorized' }))
        return
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: '/leaked' })
        res.end()
      } else if (req.url === '/events') {
        streams++
        res.writeHead(200, { 'Content-Type': 'text/event-stream' })
        res.write('data: connected\n\n')
        if (streams === 1) setTimeout(() => res.end(), 75)
      } else if (req.url === '/hang') {
        // Intentionally never answer: exercise the real request deadline.
      } else if (req.url === '/broken') {
        res.end('not JSON')
      } else if (req.url === '/interrupted') {
        res.writeHead(200)
        res.write('{"incomplete":')
        setTimeout(() => res.destroy(), 75)
      } else {
        let body = ''
        for await (const chunk of req) body += chunk
        received = body ? JSON.parse(body) : null
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ message: '서울', received }))
      }
    })
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const address = `http://127.0.0.1:${server.address().port}`
      assert.deepEqual(await officeRequest(address, 'wrong-token', '/snapshot'), {
        status: 401,
        body: { message: 'Not authorized' }
      })
      const operation = { id: 'stable-operation', value: '서울' }
      const result = await officeRequest(address, 'test-office-token', '/commit', operation)
      assert.equal(result.status, 200)
      assert.deepEqual(result.body, { message: '서울', received: operation })
      await assert.rejects(officeRequest(address, 'test-office-token', '/redirect'))
      assert.equal(leaked, 0, 'Never forward office credentials through a redirect')
      await assert.rejects(officeRequest(address, 'test-office-token', '/broken'), /unreadable/)
      await assert.rejects(
        officeRequest(address, 'test-office-token', '/interrupted'),
        /draft remains/
      )
      stop = watchOffice(address, 'test-office-token', () => notifications++)
      await waitFor(() => streams >= 2 && notifications >= 2)
      stop()
      await assert.rejects(officeRequest(address, 'test-office-token', '/hang'), /timed out/)
      assert.equal(streams, 2, 'Stopping a subscription cancels reconnects')
      console.log(
        'Native transport: authenticated GET/POST, UTF-8, redirect refusal, errors, timeout and SSE reconnection passed.'
      )

      const openssl =
        process.env.WHITE_WASH_OPENSSL ??
        (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl')
      execFileSync(
        openssl,
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          path.join(temp, 'key.pem'),
          '-out',
          path.join(temp, 'cert.pem'),
          '-days',
          '1',
          '-subj',
          '/CN=untrusted-test',
          '-addext',
          'subjectAltName=IP:127.0.0.1'
        ],
        { stdio: 'ignore', windowsHide: true }
      )
      insecure = https.createServer(
        {
          key: fs.readFileSync(path.join(temp, 'key.pem')),
          cert: fs.readFileSync(path.join(temp, 'cert.pem'))
        },
        (_req, res) => res.end('{}')
      )
      insecure.listen(0, '127.0.0.1')
      await once(insecure, 'listening')
      await assert.rejects(
        officeRequest(
          `https://127.0.0.1:${insecure.address().port}`,
          'test-office-token',
          '/snapshot'
        ),
        /certificate was not accepted \(ERR_CERT_/
      )
      console.log('Native TLS: untrusted self-signed certificate rejected with a specific error.')
      if (process.env.WHITE_WASH_OFFICE_URL) {
        const office = await officeRequest(process.env.WHITE_WASH_OFFICE_URL, '', '/snapshot')
        assert.equal(
          office.status,
          401,
          'Reach trusted office HTTPS without sending office credentials'
        )
        console.log('Native TLS: actual office server certificate accepted through Windows trust.')
      }
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    } finally {
      stop()
      server.closeAllConnections()
      server.close()
      insecure?.closeAllConnections()
      insecure?.close()
    }
  })
}
