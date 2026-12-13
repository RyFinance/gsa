import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { assets, mixes, analyze, panel, capital } from '../src/demo.ts'
import { sum } from '../src/quant.ts'

const home = mkdtempSync(join(tmpdir(), 'gsa-demo-'))
const server = spawn(process.execPath, ['dist/server.mjs'], {
  env: { ...process.env, GSA_HOME: home, GSA_PORT: '8899', GSA_NATIVE: '0', GSA_MASSIVE_KEY: '' },
})
const origin = 'http://127.0.0.1:8899'
const get = async (path) => (await fetch(origin + path, { headers: { 'X-GSA': 'terminal' } })).json()
const pc = (x) => (x * 100).toFixed(2) + '%'
const usd = (x) => (x * capital).toFixed(0)
let browser
try {
  await once(server.stdout, 'data')
  mkdirSync('qa-artifacts', { recursive: true })
  const before = await get('/state')
  const quotes = await Promise.all(assets.map(([s]) => get('/data?kind=history&s=' + s)))
  const p = panel(quotes)
  const runs = Object.keys(mixes).flatMap((profile) => [5, 3, 8].map((years) => analyze(p, profile, years)))
  const balanced = runs[0],
    base = runs.filter((r) => r.years === 5)
  const lines = [
    '# GSA demo · USD 100,000',
    '',
    'Adjusted closes from Yahoo Finance through ' +
      balanced.end +
      '. Each replay buys at the starting close and holds until the ending close. Black Friday uses the previous trading close. Dates identify windows and do not isolate causes.',
    '',
    '## Historical returns',
    '',
    '| Period | Dates | SPY | Balanced | Defensive | Growth | Balanced max drawdown | Balanced P&L USD |',
    '|---|---|---:|---:|---:|---:|---:|---:|',
  ]
  balanced.history.forEach(({ name, start, end, result: x }, i) => {
    assert(x, name)
    lines.push(
      [
        name,
        start + ' → ' + end,
        pc(x.spy),
        ...base.map((r) => pc(r.history[i].result.ret)),
        pc(x.dd),
        usd(x.ret),
      ].join(' | '),
    )
  })
  lines.push(
    '',
    '## Simulated 252-session years',
    '',
    '| Mix | Sample start | Years | Annual vol | Median | Loss frequency | 5th pct | 95th pct | Worst 5% avg | Drawdown ≥10% |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|',
  )
  for (const r of runs) {
    assert(Math.abs(sum(r.details.map((x) => x.tail)) - r.es) < 1e-10)
    assert(Math.abs(sum(r.details.map((x) => x.share)) - 1) < 1e-10)
    assert(r.es <= r.p05 && r.p05 <= r.median && r.median <= r.p95)
    lines.push(
      [r.profile, r.start, r.years, ...[r.vol, r.median, r.loss, r.p05, r.p95, r.es, r.dd10].map(pc)].join(
        ' | ',
      ),
    )
  }
  for (const r of base) {
    lines.push(
      '',
      '## ' + r.profile + ' · five-year sample',
      '',
      '| Holding | Weight | Annual vol | Variance share | Loss frequency | 5th pct | Worst 5% USD | Tariff USD | Black Friday USD | 2025 USD |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    )
    r.details.forEach((a, i) =>
      lines.push(
        [
          assets[i].join(' · '),
          ...[a.weight, a.vol, a.share, a.loss, a.p05].map(pc),
          usd(a.tail),
          ...[0, 3, 4].map((j) => usd(a.weight * r.history[j].result.moves[i])),
        ].join(' | '),
      ),
    )
  }
  lines.push(
    '',
    '## Method',
    '',
    'Each sample uses 252 sessions per year. Each mix uses the same 10,000 seeded draws of joint 10-session circular blocks within a sample. Drawdown measures the largest peak-to-trough loss within each path. Volatility and variance shares use daily returns at starting weights. Asset loss frequencies and percentiles are standalone. Worst 5% USD is the mean contribution to P&L in the portfolio’s worst 500 simulated years. Dollar figures are rounded independently.',
    '',
    'US ETF and bitcoin closes are on different clocks. Bitcoin is sampled at UTC daily closes on US trading dates, carrying weekend changes into the next session. No transaction costs, taxes or rebalancing. The scenarios depend on the chosen assets and historical sample. They cannot establish future odds or bound losses.',
    '',
  )
  writeFileSync('qa-artifacts/demo-report.md', lines.join('\n'))
  browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin + '/?fn=DEMO')
  const view = page.locator('.demo')
  const click = (name) => view.getByRole('button', { name, exact: true }).click()
  const verify = async (r) => {
    await view.getByText(pc(r.loss), { exact: true }).first().waitFor()
    assert.equal(await view.locator('tbody tr').count(), 19)
  }
  await verify(balanced)
  await page.screenshot({ path: 'qa-artifacts/demo.png' })
  await click('Black Friday')
  await view.getByText('Event impact · Black Friday', { exact: false }).waitFor()
  await click('Defensive')
  await verify(base[1])
  await view.getByText('Event impact · Black Friday', { exact: false }).waitFor()
  await click('Growth')
  await verify(base[2])
  await view.getByLabel('Sample years').selectOption('8')
  await verify(runs.at(-1))
  await page.setViewportSize({ width: 640, height: 900 })
  await page.screenshot({ path: 'qa-artifacts/demo-narrow.png' })
  assert(await view.evaluate((e) => e.scrollWidth <= e.clientWidth))
  assert.deepEqual(errors, [])
  const after = await get('/state')
  assert.deepEqual(before.books, after.books)
  assert.deepEqual(before.events, after.events)
  console.log('PASS nine risk runs, eight replays, worker, controls and unchanged ledger')
} finally {
  await browser?.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
