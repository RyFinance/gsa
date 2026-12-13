import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
const home = mkdtempSync(join(tmpdir(), 'gsa-test-'))
const start = async () => {
  const server = spawn(process.execPath, ['dist/server.mjs'], {
    env: { ...process.env, GSA_HOME: home, GSA_PORT: '8897', GSA_MASSIVE_KEY: '', GSA_NATIVE: '0' },
  })
  server.stderr.pipe(process.stderr)
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Service failed')
    }),
  ])
  return server
}
let server = await start()
mkdirSync('qa-artifacts', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
page.on('response', (r) => {
  if (!r.ok()) console.log(r.status(), r.url())
})
const click = async (name) => page.getByRole('button', { name, exact: true }).first().click()
const wait = async (text) => page.getByText(text, { exact: false }).first().waitFor({ timeout: 20000 })
const cmd = async (text) => {
  await page.keyboard.press('Control+k')
  await page.getByLabel('Command', { exact: true }).fill(text)
  await page.keyboard.press('Enter')
}
const snap = async (name) => page.screenshot({ path: 'qa-artifacts/' + name + '.png' })
try {
  await page.goto('http://127.0.0.1:8897/')
  await page.locator('.plot canvas').first().waitFor()
  await page.locator('.news a').first().waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.sector td.up,.sector td.dn').length >= 22)
  await page.getByRole('button', { name: /Americas/ }).click()
  await page.getByText('S&P 500', { exact: true }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /Americas/ }).click()
  assert.equal(await page.locator('nav').getByText('PAPER', { exact: true }).count(), 0)
  await snap('markets')
  await page.getByText('S&P 500', { exact: true }).click()
  await wait('^GSPC')
  await cmd('AAPL US Equity GP')
  await wait('Apple Inc.')
  await page.getByPlaceholder('+ Compare').fill('SPY')
  await page.getByPlaceholder('+ Compare').press('Enter')
  await wait('price Δ')
  const handle = page.locator('.divider').first(),
    rect = await handle.boundingBox()
  await page.mouse.move(rect.x + 2, rect.y + 10)
  await page.mouse.down()
  await page.mouse.move(rect.x + 62, rect.y + 10)
  await page.mouse.up()
  await page.reload()
  await wait('Apple Inc.')
  assert.ok((await page.locator('.divider').first().boundingBox()).x > rect.x + 30)
  await click('Research')
  await wait('Operating Income')
  await snap('research')
  assert.equal(await page.locator('nav').getByText('Portfolio', { exact: true }).count(), 0)
  assert.equal(await page.getByText('Import CSV', { exact: true }).count(), 0)
  await click('Execution')
  await wait('Desktop app required')
  await snap('broker')
  await click('Simulator')
  await page.getByLabel('Shares', { exact: true }).fill('2')
  await page.getByLabel('Limit USD', { exact: true }).fill('1')
  await click('Submit paper')
  await wait('Limit not met')
  await click('Cancel')
  await wait('CANCELED')
  await page.getByLabel('Limit USD', { exact: true }).fill('')
  await click('Submit paper')
  await wait('FILLED')
  await snap('execution')
  await click('Halt simulator')
  await wait('Resume paper matching')
  server.kill()
  await once(server, 'exit')
  server = await start()
  await page.reload()
  await click('Simulator')
  await wait('Resume paper matching')
  await wait('FILLED')
  await click('Resume paper matching')
  await click('Markets')
  for (const [input, expected] of [
    ['NVDA HP', 'Adj close'],
    ['NVDA GIP', '15 MIN'],
    ['NVDA DES', 'Related search results'],
    ['NVDA FA', 'Operating Income'],
    ['YC', 'Treasury par yields'],
    ['NVDA RLY', 'Approx 95%'],
    ['NVDA EQ', 'Model price'],
    ['NVDA LAB', 'Inverse volatility'],
    ['NVDA FCST', 'Record & view'],
  ]) {
    await cmd(input)
    await wait(expected)
  }
  await click('Record & view')
  await wait('Coverage')
  await cmd('ECO')
  await wait('US Bureau of Labor Statistics')
  await cmd('ERN')
  await wait('Nasdaq calendar estimates')
  await cmd('DATA')
  await wait('Check all')
  await snap('connections')
  for (const [input, expected] of [
    ['BOC', 'Bank of Canada · daily'],
    ['WB', 'World Bank · WDI'],
    ['BLS', 'CUUR0000SA0'],
    ['COT', 'CFTC · Legacy'],
  ]) {
    await cmd(input)
    await wait(expected)
  }
  await page.getByLabel('Filter series').fill('GOLD')
  await page.locator('.seriesGrid button').first().click()
  await snap('positions')
  await cmd('NVDA RV')
  await wait('FCF yield')
  await cmd('CORR')
  await wait('Pearson correlations')
  await cmd('NVDA GP')
  await page.getByRole('button', { name: 'Intraday', exact: true }).first().click()
  await page.getByLabel('Intraday source').selectOption('massive')
  await wait('Set a session key')
  await page.getByLabel('Intraday source').selectOption('intra')
  await wait('15 MIN')
  await cmd('NVDA GP')
  for (const width of [768, 375]) {
    await page.setViewportSize({ width, height: 850 })
    await page.waitForTimeout(300)
    assert.ok(await page.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await snap('width' + width)
  }
  // Isolated native-bridge stand-in. This browser cannot reach an actual broker.
  await page.addInitScript(() => {
    window.webkit = {
      messageHandlers: {
        trading: {
          postMessage: async ({ kind }) => {
            if (kind !== 'state') throw Error('Unexpected broker request')
            return {
              view: {
                account: 'TEST',
                mode: 'PAPER',
                route: 'Alpaca Paper',
                at: Date.now(),
                snapshot: {
                  cash: 100000,
                  available: 100000,
                  equity: 105000,
                  turnover: 0,
                  usdStocks: true,
                  orders: [],
                  positions: [
                    { symbol: 'NVDA', qty: 10, cost: 80, mark: 126, value: 1260, pnl: 460 },
                    { symbol: 'AAPL', qty: 10, cost: 100 },
                  ],
                },
                log: [],
              },
            }
          },
        },
      },
    }
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('http://127.0.0.1:8897/?fn=PORT&s=NVDA')
  await wait('Unrealized')
  await wait('+460.00')
  await click('RISK')
  await wait('Annual vol')
  await wait('Broker holdings')
  await cmd('SCEN')
  await wait('Hypothetical linear impact')
  await cmd('ALLOC')
  await wait('Net utility')
  await cmd('POS')
  await wait('Unrealized')
  await click('Ticket')
  await wait('Order ticket')
  assert.equal(await page.getByLabel('Broker symbol').inputValue(), 'NVDA')
  assert.deepEqual(errors, [])
  console.log(
    'PASS linked symbols, comparison, docking, working limit cancellation, halt, restart, research and narrow layouts',
  )
} catch (e) {
  await snap('failed')
  throw e
} finally {
  server.kill()
  await browser.close()
}
