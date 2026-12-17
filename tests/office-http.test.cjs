/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Node integration test. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const https = require('node:https')
const { spawn, execFileSync } = require('node:child_process')
const { once } = require('node:events')
const { randomBytes } = require('node:crypto')
const openssl =
  process.env.WHITE_WASH_OPENSSL ??
  (process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl')
test(
  'real HTTPS authentication, commit, persistent SSE, restart catch-up and startup backup',
  {
    skip:
      process.platform === 'win32' && !fs.existsSync(openssl)
        ? 'Set WHITE_WASH_OPENSSL to run TLS integration tests.'
        : false
  },
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-http-'))
    let child, events
    try {
      const key = path.join(dir, 'key.pem'),
        certificate = path.join(dir, 'cert.pem')
      execFileSync(
        openssl,
        [
          'req',
          '-x509',
          '-newkey',
          'rsa:2048',
          '-nodes',
          '-keyout',
          key,
          '-out',
          certificate,
          '-days',
          '1',
          '-subj',
          '/CN=127.0.0.1',
          '-addext',
          'subjectAltName=IP:127.0.0.1'
        ],
        { stdio: 'ignore', windowsHide: true }
      )
      const net = require('node:net').createServer()
      net.listen(0, '127.0.0.1')
      await once(net, 'listening')
      const port = net.address().port
      await new Promise((resolve) => net.close(resolve))
      const token = randomBytes(32).toString('hex')
      const configPath = path.join(dir, 'office-config.json')
      fs.writeFileSync(
        configPath,
        JSON.stringify({
          host: '127.0.0.1',
          port,
          database: path.join(dir, 'live', 'office.sqlite'),
          backups: path.join(dir, 'backups'),
          retention: 2,
          token,
          key,
          certificate
        })
      )
      const start = async () => {
        child = spawn(process.execPath, ['out-server/server/index.js', configPath], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe']
        })
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Server startup timed out')), 10000)
          child.stdout.on('data', (data) => {
            if (data.toString().includes('ready')) {
              clearTimeout(timer)
              resolve()
            }
          })
          child.once('exit', (code) => {
            clearTimeout(timer)
            reject(Error('Server exited: ' + code))
          })
        })
      }
      const request = (route, body, credential = token, splitAt) =>
        new Promise((resolve, reject) => {
          const req = https.request(
            {
              hostname: '127.0.0.1',
              port,
              path: route,
              method: body ? 'POST' : 'GET',
              ca: fs.readFileSync(certificate),
              headers: { Authorization: `Bearer ${credential}` }
            },
            (res) => {
              res.setEncoding('utf8')
              let data = ''
              res.on('data', (chunk) => {
                data += chunk
              })
              res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }))
            }
          )
          req.on('error', reject)
          if (splitAt !== undefined) {
            const bytes = Buffer.from(JSON.stringify(body))
            req.write(bytes.subarray(0, splitAt))
            // Force a Korean UTF-8 character to span separate incoming chunks.
            setTimeout(() => req.end(bytes.subarray(splitAt)), 75)
          } else req.end(body ? JSON.stringify(body) : undefined)
        })
      await start()
      assert.equal((await request('/snapshot', undefined, 'wrong')).status, 401)
      assert.equal((await request('/snapshot')).body.cursor, 0)
      assert.equal((await request('/snapshot')).body.treeContentVersion, 1)
      assert.equal((await request('/transport/status', undefined, 'wrong')).status, 401)
      assert.equal((await request('/transport/status')).body.providers.length, 4)
      assert.equal(
        (await request('/transport/status')).body.providers.find((p) => p.id === 'train')
          .configured,
        true
      )
      assert.equal((await request('/transport/stations', { provider: 'invalid' })).status, 400)
      assert.equal((await request('/transport/search', { provider: 'subway' })).status, 501)
      assert.equal((await request('/transport/search', { provider: 'invalid' })).status, 400)
      let changed
      const notification = new Promise((resolve) => {
        changed = resolve
      })
      await new Promise((resolve, reject) => {
        events = https.get(
          {
            hostname: '127.0.0.1',
            port,
            path: '/events',
            ca: fs.readFileSync(certificate),
            headers: { Authorization: `Bearer ${token}` }
          },
          (res) => {
            res.on('data', (data) => {
              const text = data.toString()
              if (text.includes('connected')) resolve()
              if (text.includes('changed')) changed()
            })
          }
        )
        events.on('error', reject)
      })
      const op = {
        id: 'http-creation',
        changes: [
          {
            id: 'software:http',
            kind: 'software',
            base: 0,
            value: {
              id: 'http',
              name: '충주공용버스터미널',
              category: 'Office',
              description: '',
              url: 'https://example.com'
            }
          }
        ]
      }
      const splitAt = Buffer.from(JSON.stringify(op)).indexOf(Buffer.from('충')) + 1
      const committed = await request('/commit', op, token, splitAt)
      assert.equal(committed.status, 200)
      assert.equal(committed.body.records[0].value.name, op.changes[0].value.name)
      let timer
      try {
        await Promise.race([
          notification,
          new Promise((_resolve, reject) => {
            timer = setTimeout(() => reject(Error('No live commit notification')), 5000)
          })
        ])
      } finally {
        clearTimeout(timer)
      }
      const ticket = {
        id: 'current',
        inputKey: JSON.stringify({ terminals: Array(5000).fill('충주공용버스터미널') }),
        generatedAt: new Date().toISOString(),
        bufferMinutes: 30,
        tickets: []
      }
      const ticketOp = {
        id: 'http-korean-tickets',
        changes: [
          { id: 'planner-tickets:current', kind: 'planner-tickets', base: 0, value: ticket }
        ]
      }
      const keySplit = Buffer.from(JSON.stringify(ticketOp)).indexOf(Buffer.from('충')) + 2
      const ticketSave = await request('/commit', ticketOp, token, keySplit)
      assert.equal(ticketSave.status, 200)
      assert.deepEqual(
        ticketSave.body.records.find((r) => r.kind === 'planner-tickets').value,
        ticket
      )
      events.destroy()
      events = undefined
      child.kill()
      await once(child, 'exit')
      child = undefined
      await start()
      const reopened = (await request('/snapshot')).body
      assert.equal(reopened.cursor, 2)
      assert.equal(
        reopened.records.find((r) => r.kind === 'planner-tickets').value.inputKey,
        ticket.inputKey
      )
      assert.equal((await request('/commit', op)).body.cursor, 1)
      assert.ok(fs.readdirSync(path.join(dir, 'backups')).length > 0)
    } finally {
      events?.destroy()
      if (child && child.exitCode === null) {
        child.kill()
        await once(child, 'exit')
      }
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
)
