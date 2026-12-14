import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { panel, mixes, assets, capital, analyze } from '../src/demo.ts'
import { performance, sectorCodes } from '../src/performance.ts'
import { views } from '../src/model.ts'
import { sum } from '../src/quant.ts'
const dir = 'qa-artifacts/'
mkdirSync(dir, { recursive: true })
const home = mkdtempSync(join(tmpdir(), 'gsa-strategy-'))
const server = spawn(process.execPath, ['dist/server.mjs'], {
  env: { ...process.env, GSA_HOME: home, GSA_PORT: '8895', GSA_NATIVE: '0', GSA_MASSIVE_KEY: '' },
})
const origin = 'http://127.0.0.1:8895'
const get = async (path) => (await fetch(origin + path, { headers: { 'X-GSA': 'terminal' } })).json()
const pc = (x) => (x * 100).toFixed(2) + '%'
const usd = (x) => x.toLocaleString('en-US', { maximumFractionDigits: 0 })
const delta = (a, h) => usd((a - h) * capital)
const lines = ['# GSA · Active versus holding', '']
function table(title, head, rows) {
  lines.push(
    '## ' + title,
    '',
    '| ' + head.join(' | ') + ' |',
    '|' + head.map((_, i) => (i ? '---:' : '---')).join('|') + '|',
    ...rows.map((r) => '| ' + r.join(' | ') + ' |'),
    '',
  )
}
let browser
try {
  await once(server.stdout, 'data')
  const before = await get('/state')
  const q = await Promise.all(
    [...assets.map(([s]) => s), 'QQQ', ...sectorCodes].map((s) => get('/data?kind=history&s=' + s)),
  )
  const p = panel(q)
  const runs = Object.keys(mixes).flatMap((mix) => [5, 3, 8].map((y) => performance(p, q, mix, y)))
  const r = runs[0]
  for (const run of runs) {
    const demo = analyze(p, run.profile, run.years)
    assert(Math.abs(run.mc.hold.median - demo.median) < 1e-9)
    assert(Math.abs(sum(run.active.rows.map((x) => x.pnl)) - run.stats[0].ret * capital) < 1e-6)
    assert.equal(run.stats.length, 8)
    for (const [i, e] of run.events.entries())
      assert(Math.abs(e.result.hold - demo.history[i].result.ret) < 1e-9)
  }
  const [a, h, b] = r.stats
  const peak = h.episodes[0],
    during = a.nav[peak.low] / a.nav[peak.peak] - 1
  lines.push(
    'USD 100,000 per portfolio. Yahoo Finance adjusted daily prices through ' +
      r.dates.at(-1) +
      '. All results are hypothetical. The default balanced sample spans ' +
      r.dates[0] +
      ' through ' +
      r.dates.at(-1) +
      '.',
    '',
    'Active finished ' +
      usd((a.ret - h.ret) * capital) +
      ' USD relative to holding. Plain rebalancing contributed ' +
      delta(b.ret, h.ret) +
      ' USD relative to holding. Changing weights based on signals added ' +
      delta(a.ret, b.ret) +
      ' USD relative to plain rebalancing.',
    '',
    'From the hold peak on ' +
      r.dates[peak.peak] +
      ' through its trough on ' +
      r.dates[peak.low] +
      ', active returned ' +
      pc(during) +
      ' versus ' +
      pc(h.dd) +
      ' for hold. The difference was ' +
      delta(during, h.dd) +
      ' USD per 100,000 at the peak. The two independent maximum drawdowns may span different dates.',
    '',
  )
  table(
    'Five-year balanced benchmarks',
    ['Method', 'End USD', 'Total', 'CAGR', 'Vol', 'Max drawdown', 'Sharpe', 'Down capture'],
    r.stats.map((x) => [
      x.name,
      usd(x.nav.at(-1)),
      pc(x.ret),
      pc(x.cagr),
      pc(x.vol),
      pc(x.dd),
      x.sharpe?.toFixed(2) ?? '—',
      pc(x.down),
    ]),
  )
  table(
    'Schedule sensitivity · same start and end dates',
    ['Mix', 'Years', 'Wins vs hold', 'Worst Δ USD', 'Median Δ USD', 'Best Δ USD', 'Smaller drawdown'],
    runs.map((x) => {
      const ds = x.schedules.map((s) => s.delta).sort((x, y) => x - y)
      return [
        x.profile,
        x.years,
        ds.filter((v) => v > 0).length + '/21',
        usd(ds[0]),
        usd(ds[10]),
        usd(ds.at(-1)),
        x.schedules.filter((s) => s.dd > x.stats[1].dd).length + '/21',
      ]
    }),
  )
  lines.push(
    'Each schedule starts with the same holdings. It waits zero to 20 sessions before the first active rebalance, then rebalances every 21 sessions. These are overlapping tests, not independent observations.',
    '',
  )
  table(
    'Net results on original samples',
    ['Mix', 'Start', 'Years', 'Active CAGR', 'Hold CAGR', 'Active DD', 'Hold DD', 'Paid USD', 'Net Δ USD'],
    runs.map((x) => [
      x.profile,
      x.dates[0],
      x.years,
      pc(x.stats[0].cagr),
      pc(x.stats[1].cagr),
      pc(x.stats[0].dd),
      pc(x.stats[1].dd),
      usd(x.active.cost),
      delta(x.stats[0].ret, x.stats[1].ret),
    ]),
  )
  for (const run of runs.filter((x) => x.years === 5)) {
    table(
      run.profile + ' event replays',
      [
        'Window',
        'Start',
        'End',
        'Fresh active',
        'Fresh hold',
        'Fresh Δ USD',
        'Running active',
        'Running hold',
        'Running Δ USD',
      ],
      run.events.map(({ name, start, finish, result: x }) => [
        name,
        start,
        finish,
        pc(x.active),
        pc(x.hold),
        delta(x.active, x.hold),
        pc(x.live.active),
        pc(x.live.hold),
        delta(x.live.active, x.live.hold),
      ]),
    )
  }
  lines.push(
    'Fresh replays begin at each starting close with the original mix. Active incurs the initial transition cost. Running replays use positions carried from December 3, 2018 and normalize both paths to 100,000 at each starting close. Positive differences in negative markets represent lower losses. Positive differences in rallies represent extra gains. Periods overlap. Do not sum them.',
    '',
  )
  table(
    'Monte Carlo · 10,000 paired years per row',
    [
      'Mix',
      'Years',
      'Active median',
      'Hold median',
      'Active wins',
      'Active loss',
      'Hold loss',
      'Active DD ≥10%',
      'Hold DD ≥10%',
      'Δ in worst 5% hold USD',
    ],
    runs.map(({ profile, years, mc: m }) => [
      profile,
      years,
      pc(m.active.median),
      pc(m.hold.median),
      pc(m.win),
      pc(m.active.loss),
      pc(m.hold.loss),
      pc(m.active.dd10),
      pc(m.hold.dd10),
      usd(m.tailDelta * capital),
    ]),
  )
  table(
    'Balanced five-year simulation tails',
    ['Method', '5th pct', 'Median', '95th pct', 'Mean worst 5%', '5th pct drawdown'],
    [r.mc.active, r.mc.hold].map((x, i) => [
      i ? 'Hold' : 'Active',
      pc(x.p05),
      pc(x.median),
      pc(x.p95),
      pc(x.es),
      pc(x.dd05),
    ]),
  )
  table(
    'Balanced trading friction',
    ['Multiplier', 'Direct costs USD', 'Terminal USD', 'Δ vs hold USD'],
    r.costs.map((x) => [x.multiple + '×', usd(x.cost), usd(x.end), usd(x.delta)]),
  )
  table(
    'Balanced net contribution',
    ['Asset', 'End USD', 'Active P&L', 'Hold P&L', 'Δ USD'],
    r.active.rows.map((x, i) => [
      assets[i].join(' · '),
      usd(x.value),
      usd(x.pnl),
      usd(r.hold.rows[i].pnl),
      usd(x.pnl - r.hold.rows[i].pnl),
    ]),
  )
  table(
    'Instantaneous scenarios on ending weights',
    ['Scenario', 'Active', 'Hold', 'Δ per 100k'],
    r.scenarios.map((x) => [x.name, pc(x.active), pc(x.hold), delta(x.active, x.hold)]),
  )
  lines.push(
    '## Assumptions',
    '',
    'Hold buys the starting mix and keeps it. Rebalance resets to starting weights every 21 trading sessions. Active follows that schedule, halves non-bill weights that lag BIL over the prior 126 sessions, and scales them by the smaller of 1 and 10% divided by the annualized 20-session volatility of the base mix. The balance goes into BIL. Signals use data through the prior session. Trading friction per side is 1 bp commission plus 4 bp slippage on ETFs or 24 bp slippage on bitcoin. No taxes, leverage or exit liquidation. Bitcoin uses UTC closes on US sessions. BIL represents Treasury bills. 60/40 holds SPY and IEF. 75% hold combines the base portfolio with 25% additional BIL.',
    '',
    'Simulated paths use paired circular 10-session blocks, the same historical return draws as DEMO, and the latest signal history as a starting point. New signals use only preceding simulated and warm-up prices. The last column compares both strategies on the same 500 worst hold outcomes. Results depend on these samples. Selection of assets and rules followed inspection of historical markets. This is retrospective research without an independent forward test.',
    '',
  )
  writeFileSync(dir + 'strategy-report.md', lines.join('\n'))
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  await page.goto(origin + '/?fn=PERF')
  const view = page.locator('.strategy')
  const click = (name) => view.getByRole('button', { name, exact: true }).click()
  const shot = (name) => page.screenshot({ path: dir + name + '.png' })
  await view.locator('.strategy-plot').waitFor()
  assert((await view.innerText()).includes(usd(a.nav.at(-1))))
  await shot('strategy')
  for (const key of Object.keys(views)) {
    await click(key)
    await view.getByText(views[key], { exact: false }).first().waitFor()
    assert(!/NaN|Infinity|undefined/.test(await view.innerText()))
    if (key === 'PRES') {
      await click('Continuous')
      assert(
        (await view.innerText()).includes(
          usd((r.events[0].result.live.active - r.events[0].result.live.hold) * capital),
        ),
      )
      await shot('preservation')
    }
    if (key === 'ATTR') assert((await view.innerText()).includes('XLK'))
    if (key === 'WEALTH') await view.getByLabel('Monthly ±').fill('-100')
    if (key === 'STRESS') await click('Liquidity freeze')
  }
  await click('Growth')
  await view.getByLabel('Strategy years').selectOption('8')
  await view.getByLabel('Trading cost multiplier').selectOption('2')
  await view.locator('.metrics').first().waitFor()
  await click('PERF')
  await page.setViewportSize({ width: 440, height: 840 })
  await shot('strategy-small')
  assert(await view.evaluate((e) => e.scrollWidth <= e.clientWidth))
  await page.getByLabel('Command', { exact: true }).fill('P&L')
  await page.keyboard.press('Enter')
  await page.getByText('Bond distributions', { exact: false }).first().waitFor()
  assert.deepEqual(errors, [])
  const after = await get('/state')
  assert.deepEqual(before.books, after.books)
  assert.deepEqual(before.events, after.events)
  console.log(
    'PASS 12 strategy views, nine paired simulations, 8 windows, 3 profiles, execution costs, narrow layout and ledger isolation',
  )
} finally {
  await browser?.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
