import { createServer } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { TradingDesk } from './trading/desk.ts'
import { ibkr } from './trading/ib.ts'
import { alpaca, questrade } from './trading/rest.ts'
import { check, message } from './trading/types.ts'
import { Connections } from './connections.ts'
import { Store } from './store.ts'
process.umask(0o077)
const root = process.env.GSA_HOME || join(homedir(), 'Library', 'Application Support', 'GSA')
mkdirSync(root, { recursive: true, mode: 0o700 })
const store = new Store(join(root, 'ledger.sqlite'))
const connections = new Connections()
const status = () => ({
  massive: connections.status().massive,
  connections: connections.status(),
  secContact: !!process.env.GSA_SEC_CONTACT,
})
if (process.env.GSA_NATIVE === '1') {
  const input = createInterface({ input: process.stdin, terminal: false })
  const desk = new TradingDesk(store.db, async (route, [a, b, c]) => {
    if (route === 'IBKR') return ibkr(a, Number(b))
    if (route === 'Questrade') return questrade(a, b, c)
    check(route === 'Alpaca Live' || route === 'Alpaca Paper', 'Unknown broker.')
    return alpaca(route === 'Alpaca Paper', a, b)
  })
  const heartbeat = setInterval(() => {
    if (desk.venue && !desk.busy && Date.now() - desk.at >= 14000)
      void desk.run({ kind: 'sync' }).catch(() => {})
  }, 5000)
  input.on('line', async (line) => {
    let id = ''
    try {
      const x = JSON.parse(line)
      id = x.id
      if (x.kind === 'configure') {
        if (x.provider === 'sec') process.env.GSA_SEC_CONTACT = x.values[0] || ''
        else connections.configure(x.provider, x.values)
        return
      }
      if (x.kind === 'research') {
        try {
          const data = await connections.read(x.dataset, x.symbol)
          process.stdout.write(JSON.stringify({ id, data }) + '\n')
        } catch (error) {
          process.stdout.write(
            JSON.stringify({ id, error: error instanceof Error ? error.message : 'Data unavailable' }) + '\n',
          )
        }
        return
      }
      const result = await desk.run(x)
      process.stdout.write(
        JSON.stringify({ id, ...(result && 'nonce' in result ? result : {}), view: desk.view() }) + '\n',
      )
    } catch (e) {
      process.stdout.write(JSON.stringify({ id, error: message(e), view: desk.view() }) + '\n')
    }
  })
  input.on('close', () => {
    clearInterval(heartbeat)
    desk.close()
    process.exit(0)
  })
} else if (process.env.GSA_MASSIVE_KEY) connections.configure('massive', [process.env.GSA_MASSIVE_KEY])
const port = Number(process.env.GSA_PORT || 8876),
  host = '127.0.0.1:' + port,
  origin = 'http://' + host
const assets: Record<string, string> = {
  '/': 'text/html',
  '/style.css': 'text/css',
  '/app.js': 'text/javascript',
  '/demo.worker.js': 'text/javascript',
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  )
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Content-Type', 'application/json')
  try {
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    ) {
      res.writeHead(403).end()
      return
    }
    const u = new URL(req.url!, origin),
      p = u.pathname
    if (req.method === 'GET' && Object.hasOwn(assets, p)) {
      res.setHeader('Content-Type', assets[p] + '; charset=utf-8')
      res.end(readFileSync(new URL(p === '/' ? 'index.html' : p.slice(1), import.meta.url)))
      return
    }
    if (p === '/health') {
      res.end(JSON.stringify({ app: 'GSA', mode: 'local', pid: process.pid }))
      return
    }
    if (req.headers['x-gsa'] !== 'terminal') {
      res.writeHead(403).end()
      return
    }
    if (req.method === 'GET' && p === '/state') {
      res.end(JSON.stringify({ ...store.state(), ...status() }))
      return
    }
    if (req.method === 'GET' && p === '/data') {
      const q = u.searchParams
      if (q.get('kind') === 'massive' && process.env.GSA_NATIVE !== '1') {
        res.end(JSON.stringify(await connections.read('massive', q.get('s') || '')))
        return
      }
      res.end(JSON.stringify(await store.load(q.get('kind')!, q.get('s')!, q.get('refresh') === '1')))
      return
    }
    if (
      req.method === 'POST' &&
      p === '/act' &&
      req.headers.origin === origin &&
      req.headers['content-type'] === 'application/json'
    ) {
      let raw = ''
      req.setEncoding('utf8')
      for await (const chunk of req) {
        raw += chunk
        if (raw.length > 500000) throw Error('Body too large')
      }
      res.end(JSON.stringify({ ...store.act(JSON.parse(raw)), ...status() }))
      return
    }
    res.writeHead(404).end()
  } catch (e: any) {
    res.statusCode = 400
    res.end(JSON.stringify({ failure: e.message }))
  }
})
server.listen(port, '127.0.0.1', () => console.log('GSA • local research • ' + origin))
