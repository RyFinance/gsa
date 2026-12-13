import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import {
  check,
  day,
  ticker,
  Denied,
  Rejected,
  message,
  type Limits,
  type Order,
  type Snapshot,
  type Ticket,
  type Venue,
} from './types.ts'
import { risk, validateLimits, validateTicket } from './risk.ts'

type Pending = {
  nonce: string
  until: number
  confirmation: string
  action: string
  limits?: Limits
  ticket?: Ticket
  mid?: number
  instrument?: string
  order?: Order
}
type Connect = (route: string, fields: string[]) => Promise<Venue>
export class TradingDesk {
  db: DatabaseSync
  connect: Connect
  venue?: Venue
  account = ''
  key = ''
  snapshot?: Snapshot
  at = 0
  busy = false
  generation = 0
  limits?: Limits
  expires = 0
  peak = 0
  blocked = ''
  mark?: { symbol: string; bid: number; ask: number; at: number; source: string; open: boolean }
  notice = ''
  pending?: Pending
  constructor(db: DatabaseSync, connect: Connect) {
    this.db = db
    this.connect = connect
    db.exec(`CREATE TABLE IF NOT EXISTS routing(ref TEXT PRIMARY KEY, owner TEXT, ticket TEXT, mid REAL, state TEXT, terminal INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS routing_log(n INTEGER PRIMARY KEY,owner TEXT, at INTEGER, event TEXT, detail TEXT);
 CREATE TABLE IF NOT EXISTS routing_peak(owner TEXT,session TEXT,equity REAL,PRIMARY KEY(owner,session));
 CREATE TABLE IF NOT EXISTS routing_stop(id INTEGER PRIMARY KEY, stopped INTEGER);
 INSERT OR IGNORE INTO routing_stop VALUES(1,0);`)
  }
  get stopped() {
    return !!this.db.prepare('SELECT stopped FROM routing_stop').get()?.stopped
  }
  log(event: string, detail: unknown = '') {
    this.db
      .prepare('INSERT INTO routing_log(owner,at,event,detail) VALUES(?,?,?,?)')
      .run(this.key, Date.now(), event, JSON.stringify(detail))
  }
  disarm() {
    this.generation++
    this.expires = 0
    this.limits = undefined
    this.pending = undefined
  }
  close() {
    this.disarm()
    this.venue?.close()
    this.venue = undefined
    this.mark = undefined
    this.snapshot = undefined
    this.at = 0
    this.account = this.key = this.notice = this.blocked = ''
  }
  view() {
    if (this.limits && (this.expires <= Date.now() || Date.now() - this.at > 45000 || this.stopped))
      this.disarm()
    const log = this.key
      ? this.db
          .prepare('SELECT at,event,detail FROM routing_log WHERE owner=? ORDER BY n DESC LIMIT 30')
          .all(this.key)
      : []
    return {
      mark: this.mark,
      mode:
        this.venue?.route === 'Alpaca Paper' ||
        (this.venue?.route === 'IBKR' && this.account.startsWith('DU'))
          ? 'PAPER'
          : this.venue?.route === 'Questrade'
            ? 'READ ONLY'
            : 'LIVE',
      route: this.venue?.route,
      account: this.account ? '…' + this.account.slice(-5) : '',
      snapshot: this.snapshot ? { ...this.snapshot, account: undefined } : undefined,
      at: this.at,
      busy: this.busy,
      stopped: this.stopped,
      limits: this.limits,
      expires: this.expires,
      block: this.blocked,
      notice: this.notice,
      log,
    }
  }
  async sync() {
    const v = this.venue!
    if (this.limits && Date.now() - this.at > 45000) this.disarm()
    const start = Date.now(),
      s = await v.snapshot()
    check(Date.now() - start < 12000 && day(start) === day(), 'Account response expired.')
    check(s.account && (!this.account || this.account === s.account), 'Account changed. Disconnect.')
    this.account = s.account
    this.key = createHash('sha256')
      .update(v.route + '/' + s.account)
      .digest('hex')
    for (const o of s.orders) o.canCancel = o.canCancel && this.owned(o)
    this.snapshot = s
    this.at = start
    this.blocked = s.block || ''
    if (Number.isFinite(s.equity)) {
      this.db
        .prepare(
          'INSERT INTO routing_peak VALUES(?,?,?) ON CONFLICT(owner,session) DO UPDATE SET equity=max(equity,excluded.equity)',
        )
        .run(this.key, day(), s.equity)
      this.peak = Number(
        this.db.prepare('SELECT equity FROM routing_peak WHERE owner=? AND session=?').get(this.key, day())
          ?.equity,
      )
    } else this.blocked = s.block || 'Missing equity.'
    const rows = this.db.prepare('SELECT * FROM routing WHERE owner=? AND terminal=0').all(this.key)
    for (const row of rows) {
      const t: Ticket & { before: number } = JSON.parse(String(row.ticket))
      if (v.lookup && !s.orders.some((o) => o.ref === row.ref)) {
        const found = await v.lookup(String(row.ref)).catch(() => undefined)
        if (found?.ref === row.ref) s.orders.unshift(found)
      }
      const matches = s.orders.filter((o) => o.ref === row.ref)
      const o = matches[0]
      if (
        matches.length !== 1 ||
        !o.id ||
        o.symbol !== t.symbol ||
        o.side !== t.side ||
        o.qty !== t.qty ||
        o.price !== t.price ||
        (o.tif || 'DAY') !== t.tif ||
        !(o.filled >= 0 && o.filled <= t.qty) ||
        (o.filled > 0 && !(o.average > 0)) ||
        (o.status.toLowerCase() === 'filled' && o.filled !== t.qty)
      ) {
        this.blocked = 'Unresolved ' + row.ref + ' · check broker records. Never resend automatically.'
        continue
      }
      const held = s.positions.filter((p) => p.symbol === t.symbol)
      const expected = t.before + (t.side === 'buy' ? o.filled : -o.filled)
      const reconciled = held.length < 2 && Math.abs((held[0]?.qty ?? 0) - expected) < 1e-7
      if (!reconciled) this.blocked = 'Waiting for position reconciliation · ' + o.ref
      const state = JSON.stringify(o)
      if (row.state !== state || (!o.working && reconciled)) {
        if (!o.working && !reconciled) continue
        const bps = o.filled
          ? Math.round(10000 * (o.average / Number(row.mid) - 1) * (t.side === 'buy' ? 1 : -1))
          : undefined
        this.log(o.status, { ref: o.ref, filled: o.filled, average: o.average, costBps: bps })
        this.db
          .prepare('UPDATE routing SET state=?,terminal=? WHERE ref=?')
          .run(state, +(!o.working && reconciled), o.ref)
      }
    }
    check(Date.now() - start < 15000, 'Reconciliation expired.')
    if (this.limits && this.peak - s.equity >= this.limits.loss) this.blocked = 'Daily loss limit reached.'
    if (this.blocked && this.limits) this.disarm()
    return s
  }
  review(p: Omit<Pending, 'nonce' | 'until'>) {
    const v = this.venue!
    const mode =
      v.route === 'Alpaca Paper' || (v.route === 'IBKR' && this.account.startsWith('DU'))
        ? 'PAPER'
        : 'LIVE · REAL MONEY'
    const confirmation = [mode, v.route + ' · ' + this.account, p.confirmation].join('\n')
    const nonce = randomUUID()
    this.pending = { ...p, confirmation, nonce, until: Date.now() + 30000 }
    return { nonce, confirmation }
  }
  async run(x: any) {
    if (x.kind === 'state') return this.view()
    if (x.kind === 'stop' || x.kind === 'disarm') {
      this.disarm()
      if (x.kind === 'stop') this.db.exec('UPDATE routing_stop SET stopped=1')
      this.log(x.kind)
      return this.view()
    }
    check(!this.busy, 'Broker request in progress.')
    this.busy = true
    const generation = this.generation
    const current = () => check(generation === this.generation, 'Authorization changed. Review again.')
    try {
      if (x.kind === 'disconnect') {
        this.log('disconnect')
        this.close()
        return
      }
      if (x.kind === 'connect') {
        check(!this.venue, 'Disconnect the current account first.')
        try {
          this.venue = await this.connect(x.route, x.fields)
          await this.sync()
          this.log('connected read-only')
        } catch (e) {
          this.close()
          throw e
        }
        return
      }
      const v = this.venue
      check(v, 'Connect the desktop broker first.')
      if (x.kind === 'quote') {
        check(ticker(x.symbol), 'Enter a US stock or ETF symbol.')
        this.mark = undefined
        this.mark = { symbol: x.symbol, ...(await v.quote(x.symbol)) }
        return
      }
      if (x.kind === 'sync') {
        await this.sync()
        return
      }
      const commit = x.kind === 'commit'
      const p = commit ? this.pending : undefined
      this.pending = undefined
      if (commit)
        check(p && p.nonce === x.nonce && p.until > Date.now(), 'Review expired or already consumed.')
      const action = p?.action ?? x.kind
      if (action === 'resume') {
        if (!commit)
          return this.review({ action, confirmation: 'Release emergency stop? Trading stays disarmed.' })
        this.disarm()
        this.db.exec('UPDATE routing_stop SET stopped=0')
        this.log('stop released')
        return
      }
      check(v.route !== 'Questrade', 'Read-only connection.')
      if (action === 'cancel') {
        const s = await this.sync()
        const o = s.orders.find((o) => o.id === (p?.order?.id ?? x.orderId) && o.working && o.canCancel)
        check(
          o && this.owned(o) && o.id && Number.isFinite(o.qty),
          'No matching working GSA order. Check the broker.',
        )
        if (!p)
          return this.review({
            action,
            order: o,
            confirmation:
              'Request cancellation of ' +
              o.side +
              ' ' +
              o.qty +
              ' ' +
              o.symbol +
              ' @ $' +
              o.price +
              '\n' +
              o.ref +
              ' · fills may still occur.',
          })
        current()
        check(o.ref === p.order?.ref && p.until > Date.now(), 'Order changed.')
        check(
          o.symbol === p.order.symbol &&
            o.qty === p.order.qty &&
            o.side === p.order.side &&
            o.price === p.order.price,
          'Order details changed.',
        )
        this.log('cancel request', o.ref)
        await v.cancel(o)
        this.notice = 'Cancellation requested. Verify final status.'
        await this.sync()
        return
      }
      check(!this.stopped, 'Emergency stop active.')
      if (action === 'arm') {
        check(!this.limits, 'Disarm before changing limits.')
        const limits = validateLimits(p?.limits ?? x.limits)
        const s = await this.sync()
        current()
        check(!this.blocked, this.blocked)
        check(this.peak - s.equity < limits.loss, 'Daily loss limit reached.')
        if (!p)
          return this.review({
            action,
            limits,
            confirmation:
              'Arm for 15 minutes? Each order needs approval.\nAllowed symbols · ' +
              limits.symbols +
              '\nOrder $' +
              limits.order +
              ' · position $' +
              limits.position +
              '\nDaily turnover $' +
              limits.daily +
              ' · drawdown $' +
              limits.loss,
          })
        check(p.until > Date.now(), 'Authorization expired.')
        this.log('armed', limits)
        this.limits = limits
        this.expires = Date.now() + 900000
        return
      }
      check(action === 'preview', 'Unknown action.')
      const ticket = validateTicket(p?.ticket ?? x.ticket)
      const requireArm = () => {
        current()
        check(
          !this.stopped && this.limits && this.expires > Date.now() && Date.now() - this.at < 45000,
          'Arm this account first.',
        )
        return this.limits
      }
      requireArm()
      const s = await this.sync()
      const limits = requireArm()
      check(!this.blocked, this.blocked)
      const q = await v.quote(ticket.symbol)
      this.mark = { symbol: ticket.symbol, ...q }
      requireArm()
      check(Date.now() - this.at < 15000, 'Account snapshot expired.')
      const mid = risk(ticket, limits, s, q, this.peak)
      if (!p)
        return this.review({
          action,
          ticket,
          mid,
          instrument: q.instrument,
          confirmation:
            ticket.side.toUpperCase() +
            ' ' +
            ticket.qty +
            ' ' +
            ticket.symbol +
            ' · ' +
            ticket.tif +
            ' LIMIT $' +
            ticket.price.toFixed(2) +
            '\nAt limit $' +
            (ticket.qty * ticket.price).toFixed(2) +
            ' before fees\n' +
            q.source +
            ' · ' +
            q.bid +
            ' / ' +
            q.ask +
            ' · ' +
            new Date(q.at).toISOString() +
            '\nSubmit this order to the broker?',
        })
      check(
        p.until > Date.now() && p.instrument === q.instrument && Math.abs(mid / p.mid! - 1) <= 0.005,
        'Review expired, listing changed or price moved over 50 bp.',
      )
      const ref = 'GSA' + randomUUID().replaceAll('-', '').slice(0, 24)
      this.db
        .prepare("INSERT INTO routing(ref,owner,ticket,mid,state) VALUES(?,?,?,?,'pending')")
        .run(
          ref,
          this.key,
          JSON.stringify({
            ...ticket,
            before: s.positions.find((p) => p.symbol === ticket.symbol)?.qty ?? 0,
          }),
          mid,
        )
      this.log('submit', { ref, ...ticket, mid })
      this.blocked = 'Awaiting reconciliation · ' + ref
      try {
        await v.send(ticket, ref, q.instrument)
      } catch (e) {
        if (e instanceof Rejected) {
          this.db.prepare("UPDATE routing SET state='rejected',terminal=1 WHERE ref=?").run(ref)
          this.log('rejected', { ref, reason: e.message })
          this.blocked = ''
          this.notice = 'Order rejected · ' + ref
          throw e
        }
        throw new Denied(
          'Submission unconfirmed · ' + ref + ' · ' + message(e) + ' Reconcile before retrying.',
        )
      }
      this.notice = 'Sent ' + ref + ' · verify fills below.'
      await this.sync()
    } catch (e) {
      if (!(e instanceof Denied) || x.kind === 'sync' || x.kind === 'commit' || x.kind === 'preview')
        this.disarm()
      if (x.kind === 'sync') {
        this.blocked = message(e)
        this.at = 0
      }
      if (x.kind === 'commit' && this.blocked.startsWith('Awaiting')) this.notice = message(e)
      this.log('blocked', message(e))
      throw e
    } finally {
      this.busy = false
    }
  }
  owned(o: Order) {
    return !!this.db.prepare('SELECT 1 FROM routing WHERE owner=? AND ref=?').get(this.key, o.ref)
  }
}
