import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { TradingDesk } from '../src/trading/desk.ts'
import { risk } from '../src/trading/risk.ts'
import { alpaca, questrade } from '../src/trading/rest.ts'
import { ibkr, inSession } from '../src/trading/ib.ts'
import { EventEmitter } from 'node:events'
import { EventName as E } from '@stoqey/ib'
import { day, type Snapshot, type Ticket, type Venue } from '../src/trading/types.ts'
const ticket: Ticket = { symbol: 'ABC', qty: 2, price: 100, side: 'buy' }
const limits = { symbols: 'ABC', daily: 1000, order: 300, position: 500, loss: 50 }
const snapshot = (): Snapshot => ({
  account: 'test-paper',
  available: 10000,
  equity: 10000,
  positions: [],
  orders: [],
  turnover: 0,
})
const mark = () => ({
  instrument: 'ABC US',
  source: 'fixture',
  bid: 99.99,
  ask: 100,
  at: Date.now(),
  open: true,
})
const connect = { kind: 'connect', route: 'Alpaca Paper', fields: [] }
const preview = { kind: 'preview', ticket }
async function review(desk: TradingDesk, x: any) {
  const p = await desk.run(x)
  if (!p || !('nonce' in p)) throw Error('Review missing')
  return { kind: 'commit', nonce: p.nonce }
}
async function fixture() {
  const db = new DatabaseSync(':memory:'),
    s = snapshot()
  const venue: Venue = {
    route: 'Alpaca Paper',
    async snapshot() {
      return structuredClone(s)
    },
    async quote() {
      return mark()
    },
    async send(t, ref) {
      s.orders.push({
        ...t,
        ref,
        id: 'one',
        working: true,
        filled: 0,
        average: 0,
        status: 'new',
        canCancel: true,
      })
    },
    async cancel() {
      s.orders[0].status = 'pending_cancel'
    },
    close() {},
  }
  const desk = new TradingDesk(db, async () => venue)
  await desk.run(connect)
  const arm = () => review(desk, { kind: 'arm', limits }).then((c) => desk.run(c))
  return { desk, venue, s, db, arm }
}
test('account scoped, single-use native review and verified fills only', async () => {
  const { desk, s, arm } = await fixture()
  await assert.rejects(desk.run(preview), /Arm/)
  await arm()
  const commit = await review(desk, preview)
  assert.equal(s.orders.length, 0)
  await desk.run(commit)
  assert.equal(s.orders[0].filled, 0)
  await assert.rejects(desk.run(commit), /consumed/)
  assert.equal(s.orders.length, 1)
  s.positions.push({ symbol: 'ABC', qty: 1, cost: 99.95 })
  Object.assign(s.orders[0], { status: 'partially_filled', filled: 1, average: 99.95 })
  await desk.run({ kind: 'sync' })
  await desk.run({ kind: 'sync' })
  assert.equal(desk.view().log.filter((e) => e.event === 'partially_filled').length, 1)
  await desk.run({ kind: 'stop' })
  await desk.run(await review(desk, { kind: 'cancel', orderId: 'one' }))
  assert.equal(desk.snapshot?.orders[0].working, true)
  Object.assign(s.orders[0], { status: 'canceled', working: false })
  await desk.run({ kind: 'sync' })
  assert.equal(desk.view().log[0].event, 'canceled')
  assert.equal(desk.stopped, true)
})
test('missing receipt survives restart and never retries', async () => {
  const { desk, venue, arm, s, db } = await fixture()
  let sent = 0,
    ref = ''
  venue.send = async (t, r) => {
    sent++
    ref = r
    throw Error('secret')
  }
  await arm()
  await assert.rejects(desk.run(await review(desk, preview)), /unconfirmed/)
  const next = new TradingDesk(db, async () => venue)
  await next.run(connect)
  assert.match(next.blocked, /Unresolved/)
  await assert.rejects(next.run({ kind: 'arm', limits }), /Unresolved/)
  assert(!JSON.stringify(next.view()).includes('secret'))
  s.orders.push({
    ...ticket,
    id: 'one',
    ref,
    status: 'filled',
    working: false,
    filled: 2,
    average: 100,
    canCancel: false,
  })
  await next.run({ kind: 'sync' })
  assert.match(next.blocked, /position reconciliation/)
  s.positions.push({ symbol: 'ABC', qty: 2, cost: 100 })
  await next.run({ kind: 'sync' })
  assert.equal(next.blocked, '')
  assert(!next.limits)
  assert.equal(sent, 1)
})
test('stop interrupts asynchronous approval, survives restart and never sells', async () => {
  const { desk, venue, arm, db, s } = await fixture()
  await arm()
  const commit = await review(desk, preview)
  venue.quote = async () => {
    await desk.run({ kind: 'stop' })
    return mark()
  }
  await assert.rejects(desk.run(commit), /Authorization/)
  assert.equal(s.orders.length, 0)
  assert(new TradingDesk(db, async () => venue).stopped)
})
test('rejects stale, volatile, restricted, unaffordable and ambiguous tickets', () => {
  const q = mark(),
    s = snapshot()
  for (const bad of [
    { at: Date.now() - 6000 },
    { at: NaN },
    { ask: 101 },
    { open: false },
    { bid: 105, ask: 105 },
  ]) {
    assert.throws(() => risk(ticket, limits, s, { ...q, ...bad }, 10000))
  }
  for (const bad of [
    { available: 201 },
    { turnover: 900 },
    { equity: 9940 },
    { positions: [{ symbol: 'ABC', qty: 4, cost: 100 }] },
    { block: 'disabled' },
  ]) {
    assert.throws(() => risk(ticket, limits, { ...s, ...bad }, q, 10000))
  }
  for (const bad of [
    { symbol: 'XYZ' },
    { qty: 1.1 },
    { qty: 4 },
    { price: 99.999 },
    { side: 'sell' as const },
  ]) {
    assert.throws(() => risk({ ...ticket, ...bad }, limits, s, q, 10000))
  }
})
test('changed quote or expired confirmation never sends', async () => {
  for (const expire of [true, false]) {
    const { desk, venue, s, arm } = await fixture()
    await arm()
    const commit = await review(desk, preview)
    if (expire) desk.pending!.until = 0
    else venue.quote = async () => ({ ...mark(), bid: 100.89, ask: 100.9 })
    await assert.rejects(desk.run(commit))
    assert(!s.orders.length)
  }
})
test('Alpaca request encoding, IEX, settlement reserve and cancellation against stub only', async (t) => {
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    urls.push(url)
    assert.equal(options.redirect, 'error')
    assert(
      url.startsWith('https://paper-api.alpaca.markets/v2/') ||
        url.startsWith('https://data.alpaca.markets/v2/'),
    )
    if (options.method === 'DELETE') return new Response(null, { status: 204 })
    if (options.method === 'POST') {
      const body = JSON.parse(String(options.body))
      assert.deepEqual(body, {
        symbol: 'ABC',
        side: 'buy',
        qty: '2',
        type: 'limit',
        time_in_force: 'day',
        limit_price: '100.00',
        extended_hours: false,
        client_order_id: 'ref',
      })
      return Response.json({ client_order_id: 'ref', id: 'one' })
    }
    const at = new Date().toISOString()
    const data: Record<string, unknown> = {
      account: {
        id: 'paper',
        status: 'ACTIVE',
        currency: 'USD',
        equity: '5000',
        cash: '4000',
        buying_power: '6000',
        account_blocked: false,
        trading_blocked: false,
      },
      positions: [],
      orders: [],
      'account/activities/FILL': [{ qty: '1', price: '50', side: 'sell' }],
      clock: { timestamp: at, is_open: true },
      'assets/ABC': {
        id: 'one',
        exchange: 'NYSE',
        symbol: 'ABC',
        class: 'us_equity',
        tradable: true,
        status: 'active',
      },
      'stocks/quotes/latest': { quotes: { ABC: { bp: 99, ap: 100, t: at } } },
    }
    return Response.json(data[url.split('/v2/')[1].split('?')[0]])
  })
  const v = alpaca(true, 'stub', 'stub')
  assert.equal((await v.snapshot()).available, 3950)
  assert.equal((await v.quote('ABC')).ask, 100)
  await v.send(ticket, 'ref', 'one')
  await v.cancel({ id: 'one' } as any)
  assert(urls.at(-1)?.endsWith('/orders/one'))
  assert.throws(() => questrade('123456', 'stub', 'https://api01.iq.questrade.com.example.org'))
  await assert.rejects(
    questrade('123456', 'stub', 'https://api01.iq.questrade.com').send(ticket, 'ref', 'one'),
    /read-only/,
  )
})
test('IBKR event adapter validates liquid hours, matches account and sends USD SMART DAY limits to a fake socket', async () => {
  assert(!inSession('20261225:CLOSED', 'US/Eastern', Date.parse('2026-12-25T16:00Z')))
  assert(!inSession('20261224:0930-20261224:1300', 'US/Eastern', Date.parse('2026-12-24T19:00Z')))
  const socket = new EventEmitter(),
    a = 'DU1234',
    d = day().replaceAll('-', '')
  let sent: any
  Object.assign(socket, {
    isConnected: true,
    connect() {
      socket.emit(E.nextValidId, 15)
      socket.emit(E.managedAccounts, a)
    },
    disconnect() {},
    reqAccountSummary(id: number, g: string, tags: string) {
      for (const tag of tags.split(',')) socket.emit(E.accountSummary, id, a, tag, '999', 'USD')
      socket.emit(E.accountSummaryEnd, id)
    },
    cancelAccountSummary() {},
    cancelPositions() {},
    reqPositions() {
      socket.emit(E.positionEnd)
    },
    reqCompletedOrders() {
      socket.emit(E.completedOrdersEnd)
    },
    reqAllOpenOrders() {
      socket.emit(E.openOrderEnd)
    },
    reqExecutions(id: number) {
      socket.emit(E.execDetailsEnd, id)
    },
    reqContractDetails(id: number, c: any) {
      socket.emit(E.contractDetails, id, {
        contract: { ...c, conId: 44, primaryExch: 'NYSE' },
        timeZoneId: 'US/Eastern',
        liquidHours: d + ':0000-2400',
      })
      socket.emit(E.contractDetailsEnd, id)
    },
    reqTickByTickData(id: number) {
      socket.emit(E.tickByTickBidAsk, id, Date.now() / 1000, 99.99, 100)
    },
    placeOrder(id: number, c: any, o: any) {
      sent = { id, c, o }
    },
  })
  const v = await ibkr(a, 7497, socket as any)
  assert.equal((await v.snapshot()).available, 999)
  const q = await v.quote('ABC')
  await v.send(ticket, 'ref', q.instrument)
  assert.deepEqual(
    [sent.id, sent.o.account, sent.o.tif, sent.o.orderType, sent.c.exchange, sent.o.transmit],
    [15, a, 'DAY', 'LMT', 'SMART', true],
  )
  socket.emit(E.disconnected)
  await assert.rejects(v.send(ticket, 'ref', q.instrument), /disconnected/)
})

test('order lookup recovers a missing history row without resubmission', async () => {
  const { desk, venue, s, arm } = await fixture()
  await arm()
  await desk.run(await review(desk, preview))
  const record = s.orders.pop()!
  venue.lookup = async (ref) => {
    assert.equal(ref, record.ref)
    return record
  }
  await desk.run({ kind: 'sync' })
  assert.equal(desk.blocked, '')
  assert.equal(desk.snapshot?.orders[0].working, true)
  await assert.rejects(desk.run(preview), /working/)
})
test('broker rejections disarm and log the reference', async () => {
  const { Rejected } = await import('../src/trading/types.ts')
  const { desk, venue, arm } = await fixture()
  await arm()
  venue.send = async () => {
    throw new Rejected('Order forbidden')
  }
  await assert.rejects(desk.run(await review(desk, preview)), /forbidden/)
  assert(!desk.limits)
  assert(desk.view().log.some((row) => row.event === 'rejected'))
  assert.equal(desk.db.prepare('select count(*) as n from routing where terminal=0').get()?.n, 0)
})
test('authorized account cannot change and stale heartbeat cancels authorization', async () => {
  const { desk, s, arm } = await fixture()
  await arm()
  desk.at -= 46000
  await desk.run({ kind: 'sync' })
  assert(!desk.limits)
  await arm()
  s.account = 'different'
  await assert.rejects(desk.run(preview), /Account changed/)
  assert(!desk.limits)
})
