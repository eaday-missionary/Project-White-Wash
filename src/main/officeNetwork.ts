import { net, session, type ClientRequest } from 'electron'

// Chromium uses Windows certificate verification, including explicitly trusted
// self-signed server certificates. Electron's Node TLS verifier differs here.
function request(address: string, token: string, route: string, method = 'GET'): ClientRequest {
  const req = net.request({
    url: new URL(route, address).href,
    method,
    session: session.fromPartition('whitewash-office', { cache: false }),
    useSessionCookies: false,
    redirect: 'error'
  })
  req.setHeader('Authorization', `Bearer ${token}`)
  req.setHeader('Content-Type', 'application/json')
  req.setHeader('Cache-Control', 'no-cache')
  return req
}

function connectionError(error: Error): Error {
  const code = error.message.match(/\bERR_[A-Z_]+\b/)?.[0]
  let message: string
  if (code?.startsWith('ERR_CERT_') || code === 'ERR_SSL_PROTOCOL_ERROR') {
    message = `The office server certificate was not accepted (${code}). Check that this computer trusts the server certificate and that its address and expiry are correct.`
  } else if (code === 'ERR_CONNECTION_REFUSED') {
    message =
      'The office server refused the connection. Check that the server is running at the saved address and port.'
  } else if (code === 'ERR_NAME_NOT_RESOLVED') {
    message = 'The office server name could not be found. Check the saved server address.'
  } else {
    message = `Cannot reach the office server${code ? ` (${code})` : ''}. Check its address, firewall, and office network.`
  }
  return Error(`${message} Your draft remains on this computer.`)
}

export function officeRequest(
  address: string,
  token: string,
  route: string,
  body?: unknown
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const req = request(address, token, route, body ? 'POST' : 'GET')
    let settled = false
    const fail = (error: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      req.abort()
      reject(error)
    }
    const timer = setTimeout(
      () =>
        fail(
          Error(
            'Office server timed out. Check that the server computer is awake and connected. Your draft remains on this computer.'
          )
        ),
      route.startsWith('/transport/') ? 60000 : 15000
    )
    req.on('error', (error) => fail(connectionError(error)))
    req.on('response', (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > 64 * 1024 * 1024) {
          fail(Error('Office response is too large. Your draft remains on this computer.'))
          return
        }
        chunks.push(chunk)
      })
      res.on('error', (error) => fail(connectionError(error)))
      res.on('aborted', () =>
        fail(Error('The office response was interrupted. Your draft remains on this computer.'))
      )
      res.on('end', () => {
        if (settled) return
        try {
          const result = {
            status: res.statusCode,
            body: JSON.parse(Buffer.concat(chunks).toString())
          }
          settled = true
          clearTimeout(timer)
          resolve(result)
        } catch {
          fail(
            Error(
              'The office server sent an unreadable response. Your draft remains on this computer.'
            )
          )
        }
      })
    })
    req.end(body ? JSON.stringify(body) : undefined)
  })
}

export function watchOffice(address: string, token: string, changed: () => void): () => void {
  let stopped = false
  let reconnect: ReturnType<typeof setTimeout> | undefined
  let stopConnection = (): void => {}
  const connect = (): void => {
    if (stopped) return
    const req = request(address, token, '/events')
    let finished = false
    let idle: ReturnType<typeof setTimeout>
    const retry = (): void => {
      if (finished) return
      finished = true
      clearTimeout(idle)
      req.abort()
      if (!stopped) reconnect = setTimeout(connect, 5000)
    }
    const resetIdle = (): void => {
      clearTimeout(idle)
      idle = setTimeout(retry, 45000)
    }
    resetIdle()
    req.on('error', retry)
    req.on('response', (res) => {
      if (res.statusCode !== 200) {
        retry()
        return
      }
      res.on('data', (chunk: Buffer) => {
        resetIdle()
        // Notifications are refresh hints, not an authoritative change log.
        if (chunk.toString().includes('data:')) changed()
      })
      res.on('end', retry)
      res.on('error', retry)
      res.on('aborted', retry)
    })
    stopConnection = (): void => {
      finished = true
      clearTimeout(idle)
      req.abort()
    }
    req.end()
  }
  connect()
  return () => {
    stopped = true
    clearTimeout(reconnect)
    stopConnection()
  }
}
