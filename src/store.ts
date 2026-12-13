import { DatabaseSync } from 'node:sqlite'
import { type Book, type Feed, type Quote, fresh, openOrder } from './model.ts'
import { mandate, ticket, execute, requireThat } from './broker.ts'
import { complete, foresight } from './quant.ts'
import { provide } from './providers.ts'
export class Store {
  db: DatabaseSync
  pending = new Map<string, Promise<any>>()
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=4000;
 CREATE TABLE IF NOT EXISTS outcomes(id TEXT PRIMARY KEY, symbol TEXT NOT NULL, asof TEXT NOT NULL, horizon INTEGER NOT NULL, recorded INTEGER NOT NULL, score TEXT);
 CREATE TABLE IF NOT EXISTS cache(k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS books(k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, id TEXT UNIQUE,book TEXT,ts INTEGER,kind TEXT,payload TEXT);`)
    this.db.prepare('INSERT OR IGNORE INTO settings VALUES (?,?)').run('halt', 'false')
    if (!this.db.prepare("SELECT 1 FROM books WHERE COALESCE(json_extract(v,'$.snapshot'),0)=0").get()) {
      const b = fresh()
      this.write('books', b.id, b)
    }
  }
  read(table: string, k: string) {
    const row = this.db.prepare('SELECT v FROM ' + table + ' WHERE k=?').get(k)
    return row ? JSON.parse(String(row.v)) : undefined
  }
  write(table: string, k: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO ' + table + ' VALUES (?,?)').run(k, JSON.stringify(value))
  }
  // Persist the first available maturity observation. Use the same adjustment
  // vintage at both ends so a later distribution cannot shift just one price.
  evaluate(q: Quote) {
    const rows = this.db.prepare('SELECT * FROM outcomes WHERE symbol=? AND score IS NULL').all(q.symbol)
    if (!rows.length) return
    const bars = complete(q)
    for (const row of rows) {
      const i = bars.findIndex((b) => b.date === row.asof)
      if (i < 0) continue
      const base = bars[i].a,
        end = bars[i + Number(row.horizon)]
      if (!base || !end?.a || end.t <= Number(row.recorded)) continue
      const realized = end.a / base - 1
      const report = JSON.parse(
        String(this.db.prepare('SELECT payload FROM events WHERE id=?').get(row.id)?.payload),
      ).input.report
      const scores = report.models.map((m: any) => ({
        window: m.window,
        hit: realized >= m.low && realized <= m.high,
        absoluteError: Math.abs(realized - m.mid),
      }))
      this.db
        .prepare('UPDATE outcomes SET score=? WHERE id=? AND score IS NULL')
        .run(
          JSON.stringify({ realized, scores, end: end.date, observed: q.fetched, source: q.source }),
          row.id,
        )
    }
  }
  async load(kind: string, s: string, refresh = false, provider = provide): Promise<any> {
    const k = kind + ':' + s,
      c = this.read('cache', k)
    if (
      c &&
      !refresh &&
      Date.now() - c.fetched <
        (c.error
          ? 30000
          : kind === 'intra'
            ? 60000
            : kind === 'daily'
              ? 900000
              : kind === 'search'
                ? 300000
                : 21600000)
    )
      return c
    if (this.pending.has(k)) return this.pending.get(k)
    const job = provider(kind, s)
      .then((data) => {
        const value = { ...data, fetched: Date.now() }
        this.write('cache', k, value)
        if (kind === 'daily') this.evaluate(value)
        return value
      })
      .catch((e) => {
        if (!c) throw e
        const value = { ...c, error: String(e.message) }
        this.write('cache', k, value)
        return value
      })
      .finally(() => this.pending.delete(k))
    this.pending.set(k, job)
    return job
  }
  state() {
    const books = this.db
      .prepare("SELECT v FROM books WHERE COALESCE(json_extract(v,'$.snapshot'),0)=0")
      .all()
      .map((r) => JSON.parse(String(r.v)))
    const events = this.db
      .prepare(
        'SELECT events.*,outcomes.score FROM events LEFT JOIN outcomes USING(id) ORDER BY seq DESC LIMIT 300',
      )
      .all()
      .map((r) => ({
        ...r,
        book: String(r.book),
        score: r.score ? JSON.parse(String(r.score)) : null,
        payload: JSON.parse(String(r.payload)),
      }))
    const active = new Set(books.map((b) => b.id))
    return {
      books,
      halt: this.read('settings', 'halt'),
      events: events.filter((e) => active.has(e.book)),
      now: Date.now(),
    }
  }
  act(x: any) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const now = Date.now()
      requireThat(typeof x.id === 'string' && x.id.length >= 8, 'Request ID required')
      const old = this.db.prepare('SELECT kind,payload FROM events WHERE id=?').get(x.id)
      if (old) {
        requireThat(
          JSON.stringify(JSON.parse(String(old.payload)).input) === JSON.stringify(x),
          'Request ID conflict',
        )
        this.db.exec('COMMIT')
        return this.state()
      }
      let b: Book = this.read('books', x.book)
      requireThat(b && !b.snapshot, 'Unknown simulator account')
      let result: any
      if (x.kind === 'stop' || x.kind === 'resume') {
        this.write('settings', 'halt', x.kind === 'stop')
        if (x.kind === 'stop' && x.cancel) {
          for (const a of this.state().books as Book[]) {
            for (const o of a.orders.filter(openOrder)) o.status = 'CANCELED'
            a.rev++
            this.write('books', a.id, a)
          }
          b = this.read('books', x.book)
        }
      } else if (x.kind === 'experiment' || x.kind === 'forecast') {
        requireThat(x.report && x.report.version, 'Versioned report required')
        if (x.kind === 'forecast') {
          const quote = this.read('cache', 'daily:' + x.report.symbol)
          requireThat(
            quote && JSON.stringify(foresight(quote, x.report.horizon)) === JSON.stringify(x.report),
            'Data changed. Refresh forecast inputs.',
          )
          this.db
            .prepare('INSERT INTO outcomes(id,symbol,asof,horizon,recorded) VALUES (?,?,?,?,?)')
            .run(x.id, x.report.symbol, x.report.asof, x.report.horizon, now)
        }
      } else {
        requireThat(b.rev === x.rev, 'Portfolio changed. Refresh and try again.')
        if (x.kind === 'mandate') mandate(b, x.rules)
        else if (x.kind === 'order' || x.kind === 'step' || x.kind === 'cancel') {
          const o = x.kind === 'order' ? ticket(b, x, now) : b.orders.find((o) => o.id === x.orderId)
          requireThat(o && openOrder(o), 'No working order')
          if (x.kind === 'cancel') o.status = 'CANCELED'
          else {
            const feed: Feed = {}
            for (const s of [...b.positions.map((p) => p.symbol), o.symbol])
              feed[s] = this.read('cache', 'daily:' + s)
            result = execute(b, o, feed, this.read('settings', 'halt'), now)
          }
          result = { ...result, order: o }
        } else throw Error('Unknown action')
      }
      if (!['experiment', 'forecast', 'stop', 'resume'].includes(x.kind)) {
        b.rev++
        this.write('books', b.id, b)
      }
      this.db
        .prepare('INSERT INTO events(id,book,ts,kind,payload) VALUES (?,?,?,?,?)')
        .run(x.id, b.id, now, x.kind, JSON.stringify({ input: x, result, cash: b.cash, version: b.version }))
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    return this.state()
  }
}
