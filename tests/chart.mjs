import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
const home = mkdtempSync(join(tmpdir(), 'gsa-chart-'))
const server = spawn(process.execPath, ['dist/server.mjs'], {
  env: { ...process.env, GSA_HOME: home, GSA_PORT: '8898', GSA_NATIVE: '0', GSA_MASSIVE_KEY: '' },
})
await once(server.stdout, 'data')
const browser = await chromium.launch({ channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1200, height: 820 } })
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.log(e.message)
})
const chart = page.locator('section[data-fn=GP]').first(),
  plot = chart.locator('.plot')
const windowLabel = chart.locator('.window-range')
const view = async () => {
  await page.waitForTimeout(350)
  const result = await windowLabel.evaluate((e) => ({
    left: +e.dataset.from,
    right: +e.dataset.to,
    span: +e.dataset.to - +e.dataset.from,
    text: e.innerText,
  }))
  console.log(result.text)
  return result
}
const press = async (name) => chart.getByTitle(name, { exact: true }).click()
const button = async (name) => chart.getByRole('button', { name, exact: true }).click()
const shot = async (name) => page.screenshot({ path: 'qa-artifacts/' + name + '.png' })
mkdirSync('qa-artifacts', { recursive: true })
try {
  await page.goto('http://127.0.0.1:8898/')
  await windowLabel.getByText(/bars/).waitFor()
  const first = await view()
  assert(first.span > 100 && first.span < 150)
  await page.setViewportSize({ width: 1550, height: 820 })
  const wider = await view()
  assert(wider.span > first.span + 15)
  const area = await plot.boundingBox()
  await page.mouse.move(area.x + area.width * 0.54, area.y + area.height * 0.48)
  await page.mouse.wheel(0, -280)
  const closer = await view()
  assert(closer.span < wider.span)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.8, area.y + area.height * 0.48, { steps: 12 })
  await page.mouse.up()
  const panned = await view()
  assert(panned.right < closer.right - 3)
  await chart.getByPlaceholder('+ Compare').fill('SPY')
  await chart.getByPlaceholder('+ Compare').press('Enter')
  await chart
    .locator('.legend')
    .getByText(/SPY.*from/)
    .waitFor()
  const pair = await view()
  assert(Math.abs(pair.right - panned.right) < 3)
  await press('Expand or restore')
  const expanded = await view()
  assert(expanded.span > pair.span + 10)
  await shot('chart-expanded')
  await press('Expand or restore')
  const restored = await view()
  assert(Math.abs(restored.right - pair.right) < 3 && Math.abs(restored.span - pair.span) < 5)
  await chart.getByText(/price Δ/).click()
  const single = await view()
  assert(Math.abs(single.right - restored.right) < 3)
  await press('Candles')
  await press('Reset chart view')
  await button('YTD')
  const ytd = await view()
  assert.equal(ytd.text.slice(0, 4), ytd.text.slice(13, 17))
  await button('5Y')
  await page.waitForFunction(() => +document.querySelector('.window-range')?.dataset.to > 1100, null, {
    timeout: 25000,
  })
  assert((await view()).span > 1100)
  await button('1M')
  assert((await view()).span < 27)
  await button('6M')
  await shot('chart-candles')
  assert.deepEqual(errors, [])
  console.log('PASS resize, wheel, drag, comparison, expansion, restore, longer history and preset zoom')
} catch (e) {
  await shot('chart-error')
  throw e
} finally {
  await browser.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
