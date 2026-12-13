import { createServer } from 'node:http'
import { readFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Store } from './store.ts'
process.umask(0o077)
const root = process.env.GSA_HOME || join(homedir(), 'Library', 'Application Support', 'GSA')
mkdirSync(root, { recursive: true, mode: 0o700 })
const store = new Store(join(root, 'ledger.sqlite'))
const port = Number(process.env.GSA_PORT || 8876),
  host = '127.0.0.1:' + port,
  origin = 'http://' + host
const assets: Record<string, string> = {
  '/': 'text/html',
  '/style.css': 'text/css',
  '/app.js': 'text/javascript',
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
      res.end(JSON.stringify({ app: 'GSA', mode: 'simulation', pid: process.pid }))
      return
    }
    if (req.headers['x-gsa'] !== 'terminal') {
      res.writeHead(403).end()
      return
    }
    if (req.method === 'GET' && p === '/state') {
      res.end(JSON.stringify(store.state()))
      return
    }
    if (req.method === 'GET' && p === '/data') {
      const q = u.searchParams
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
      res.end(JSON.stringify(store.act(JSON.parse(raw))))
      return
    }
    res.writeHead(404).end()
  } catch (e: any) {
    res.statusCode = 400
    res.end(JSON.stringify({ failure: e.message }))
  }
})
server.listen(port, '127.0.0.1', () => console.log('GSA • simulation only • ' + origin))
