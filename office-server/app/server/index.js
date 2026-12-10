import { createServer } from 'node:https';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, isAbsolute, relative, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { OfficeDatabase } from './database/store.js';
import { AsamaruTransport, TransportError } from './transport.js';
if (!process.argv[2] || !isAbsolute(process.argv[2]))
    throw Error('Supply an absolute path to private office configuration outside the program folder.');
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const k of ['database', 'backups', 'certificate', 'key', 'token', 'host'])
    if (typeof config[k] !== 'string' || !config[k])
        throw Error(`Missing configuration: ${k}`);
if (config.token.length < 32 || !Number.isInteger(config.retention) || config.retention < 1)
    throw Error('Use a random token of at least 32 characters and retention >= 1.');
if (resolve(dirname(config.database)) === resolve(config.backups))
    throw Error('Backups must use a separate directory.');
const programRoot = resolve(import.meta.dirname, '../..');
for (const path of [
    process.argv[2],
    config.database,
    config.backups,
    config.certificate,
    config.key
]) {
    if (!isAbsolute(path) ||
        /onedrive/i.test(path) ||
        (!isAbsolute(relative(programRoot, resolve(path))) &&
            relative(programRoot, resolve(path)) !== '..' &&
            !relative(programRoot, resolve(path)).startsWith('..' + sep)))
        throw Error('Configuration, data, backups and keys must use absolute paths outside OneDrive and the program/source folder.');
}
if (!/^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|127\.0\.0\.1)$/.test(config.host))
    throw Error('Bind to the server private office IPv4 address or loopback only.');
if (config.port !== undefined &&
    (!Number.isInteger(config.port) || config.port < 1024 || config.port > 65535))
    throw Error('Invalid office server port.');
mkdirSync(dirname(config.database), { recursive: true });
const store = new OfficeDatabase(config.database);
const transport = new AsamaruTransport(resolve(dirname(config.database), 'transport-cache'));
const clients = new Set();
const server = createServer({ cert: readFileSync(config.certificate), key: readFileSync(config.key), minVersion: 'TLSv1.2' }, async (req, res) => {
    const supplied = Buffer.from(req.headers.authorization ?? '');
    const expected = Buffer.from(`Bearer ${config.token}`);
    const reply = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(body));
    };
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
        reply(401, { message: 'Office credentials were not accepted.' });
        return;
    }
    try {
        if (req.method === 'GET' && req.url === '/transport/status') {
            reply(200, transport.status());
            return;
        }
        if (req.method === 'POST' &&
            ['/transport/stations', '/transport/search'].includes(req.url ?? '')) {
            let body = '';
            // Decode across chunk boundaries so Korean characters remain intact.
            req.setEncoding('utf8');
            for await (const chunk of req) {
                body += chunk;
                if (Buffer.byteLength(body) > 4096) {
                    reply(413, { message: 'Route search is too large.' });
                    return;
                }
            }
            try {
                const input = JSON.parse(body);
                if (!input || typeof input !== 'object' || Array.isArray(input))
                    throw new SyntaxError();
                reply(200, req.url === '/transport/stations'
                    ? { stations: await transport.stations(input.provider, input.refresh === true) }
                    : await transport.search(input));
            }
            catch (error) {
                reply(error instanceof TransportError
                    ? error.status
                    : error instanceof SyntaxError
                        ? 400
                        : 502, {
                    message: error instanceof TransportError
                        ? error.message
                        : 'The route search could not be completed.'
                });
            }
            return;
        }
        if (req.method === 'GET' && req.url === '/snapshot') {
            reply(200, store.snapshot());
            return;
        }
        if (req.method === 'GET' && req.url === '/events') {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
            res.write('data: connected\n\n');
            clients.add(res);
            res.on('close', () => clients.delete(res));
            return;
        }
        if (req.method === 'POST' && req.url === '/commit') {
            let body = '';
            req.setEncoding('utf8');
            for await (const chunk of req) {
                body += chunk;
                if (Buffer.byteLength(body) > 8 * 1024 * 1024) {
                    reply(413, { message: 'Save is too large.' });
                    return;
                }
            }
            const result = store.commit(JSON.parse(body));
            reply(result.status, result.body);
            if (result.status === 200)
                for (const client of clients)
                    client.write(`data: changed\n\n`);
            return;
        }
        reply(404, { message: 'Unknown office request.' });
    }
    catch {
        reply(500, {
            message: 'The server could not commit this save. Your edits remain pending. Ask the server administrator to check disk space and the data folder.'
        });
    }
});
setInterval(() => {
    for (const client of clients)
        client.write(': heartbeat\n\n');
}, 15000).unref();
let backingUp = false;
async function automaticBackup() {
    if (backingUp)
        return;
    backingUp = true;
    try {
        await store.backup(config.backups, config.retention);
    }
    catch {
        console.error('Database backup failed. Check backup folder and disk space.');
    }
    finally {
        backingUp = false;
    }
}
await automaticBackup();
setInterval(() => void automaticBackup(), 60 * 60 * 1000).unref();
server.listen(config.port ?? 47831, config.host, () => console.log('Office server ready on configured private address.'));
for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
        for (const c of clients)
            c.end();
        server.close(() => {
            store.db.close();
            process.exit(0);
        });
    });
