import test from 'node:test'
import assert from 'node:assert/strict'
import { Connections, financials } from '../src/connections.ts'
import { commitments, publicData } from '../src/public.ts'
import { annualFacts } from '../src/providers.ts'
import { command } from '../src/model.ts'
import { points } from '../src/series.ts'

test('data functions route and periods keep zeros while omitting gaps', () => {
  for (const name of ['FRED', 'BLS', 'BOC', 'WB', 'COT', 'WIRE', 'FMP', 'TAPE', 'DATA'])
    assert.equal(command(name, 'AAPL').fn, name)
  assert.deepEqual(
    points([
      ['2024', '0'],
      ['2025', '1'],
      ['2022', null],
      ['2023', '.'],
      ['2021', ''],
    ]),
    [
      { date: '2025', value: 1 },
      { date: '2024', value: 0 },
    ],
  )
})
test('FRED requests are deduplicated, sanitized and cleared on rotation', async (t) => {
  const c = new Connections()
  c.configure('fred', ['fixtureSecret'])
  let n = 0
  t.mock.method(globalThis, 'fetch', async (url: string, opts: RequestInit) => {
    n++
    assert.equal(opts.redirect, 'error')
    assert.equal(new URL(url).origin, 'https://api.stlouisfed.org')
    if (n > 1) throw Error('fixtureSecret')
    return Response.json({ observations: [{ date: '2025-11-01', value: '0.5' }] })
  })
  await assert.rejects(c.read('fred', 'X&Y'))
  await Promise.all([c.read('fred', 'DGS10'), c.read('fred', 'DGS10')])
  assert.equal(n, 1)
  c.configure('fred', ['rotated'])
  await assert.rejects(c.read('fred', 'DGS10'), /unavailable/)
  assert(!JSON.stringify(c.status()).includes('fixtureSecret'))
  c.configure('fred', [])
  await assert.rejects(c.read('fred', 'DGS10'), /Set fred/)
})
test('late authenticated responses after credential removal are discarded', async (t) => {
  const c = new Connections()
  c.configure('finnhub', ['test'])
  t.mock.method(globalThis, 'fetch', async () => {
    c.configure('finnhub', [])
    return Response.json([])
  })
  await assert.rejects(c.read('finnhub', 'AAPL'), /changed/)
  assert.equal(c.status().finnhub.configured, false)
})
test('IEX snapshots never use broker URLs and retain missing records', async (t) => {
  const c = new Connections()
  c.configure('alpaca', ['PK_TEST', 'private'])
  t.mock.method(globalThis, 'fetch', async (url: string, options: any) => {
    assert.equal(new URL(url).origin, 'https://data.alpaca.markets')
    assert.equal(new URL(url).searchParams.get('feed'), 'iex')
    assert.equal(options.headers['APCA-API-SECRET-KEY'], 'private')
    assert(!url.includes('private'))
    return Response.json({ AAPL: { latestQuote: { bp: 100, ap: 100.25, t: '2025-01-02T10:00:00Z' } } })
  })
  await assert.rejects(c.read('alpaca', 'AAPL,../orders'))
  const d = await c.read('alpaca', 'AAPL,NVDA')
  assert.equal(d.rows[0].bid, 100)
  assert.equal(d.rows[1].last, null)
  assert(!JSON.stringify(d).includes('private'))
})
test('FMP joins statements by reporting period and blocks mismatches', () => {
  const x = { date: '2024-12-31', symbol: 'AAA', reportedCurrency: 'USD' }
  const r = financials(
    [[{ ...x, netIncome: 0 }], [{ ...x, totalAssets: 42 }], [{ ...x, operatingCashFlow: 8 }]],
    'AAA',
  )
  assert.deepEqual(r.rows[x.date], { NetIncome: 0, TotalAssets: 42, OperatingCashFlow: 8 })
  assert.throws(() => financials([[x, { ...x, reportedCurrency: 'CAD' }]], 'AAA'))
  assert.throws(() => financials([[x]], 'BBB'))
})
test('SEC facts exclude quarterly periods and use latest annual revisions', () => {
  const x = { fp: 'FY', start: '2024-01-01', end: '2024-12-31', filed: '2025-01-20', form: '10-K', val: 45 }
  const data = annualFacts({
    facts: {
      'us-gaap': {
        NetIncomeLoss: {
          units: {
            USD: [
              x,
              { ...x, val: 50, filed: '2025-02-20', form: '10-K/A' },
              { ...x, val: 99, filed: '2025-03-20', start: '2024-10-01' },
            ],
          },
        },
      },
    },
  })
  assert.equal(data.rows[x.end].NetIncome, 50)
})
test('COT keeps latest report, separates commercial net, preserves leading zeros and rejects missing sizes', () => {
  const x = {
    cftc_contract_market_code: '001',
    market_and_exchange_names: 'GOLD',
    report_date_as_yyyy_mm_dd: '2026-01-13',
    open_interest_all: '100',
    noncomm_positions_long_all: '10',
    noncomm_positions_short_all: '30',
    comm_positions_long_all: '22',
    comm_positions_short_all: '2',
  }
  const data = commitments([
    x,
    { ...x, report_date_as_yyyy_mm_dd: '2026-01-06' },
    { ...x, cftc_contract_market_code: '002', open_interest_all: null },
  ])
  assert.equal(data.rows.length, 1)
  assert.equal(data.rows[0].id, '001')
  assert.equal(data.rows[0].points[0].value, -20)
  assert.equal(data.rows[0].commercial, 20)
  assert.equal(data.previous, '2026-01-06')
})
test('monthly BLS excludes annual M13, World Bank respects indicator, Canadian rates skip missing observations', async () => {
  const bls = await publicData('bls', 'CUUR0000SA0', async () => ({
    status: 'REQUEST_SUCCEEDED',
    Results: {
      series: [
        {
          seriesID: 'CUUR0000SA0',
          data: [
            { year: '2024', period: 'M02', value: '250' },
            { year: '2024', period: 'M13', value: '251' },
          ],
        },
      ],
    },
  }))
  assert.equal(bls.rows[0].points.length, 1)
  const wb = await publicData('wb', 'SP.POP.TOTL', async () => [
    {},
    [
      {
        indicator: { id: 'SP.POP.TOTL' },
        date: '2024',
        countryiso3code: 'CAN',
        country: { value: 'Canada' },
        value: 100,
      },
      { indicator: { id: 'wrong' }, date: '2025', value: 600 },
    ],
  ])
  assert.equal(wb.rows[0].points[0].value, 100)
  const boc = await publicData('boc', 'CA', async () => ({
    observations: [{ d: '2024-10-01', FXUSDCAD: { v: '1.4' } }, { d: '2024-10-02' }],
  }))
  assert.equal(boc.rows.length, 1)
  assert.equal(boc.rows[0].points.length, 1)
})
