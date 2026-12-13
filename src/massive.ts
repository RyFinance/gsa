import type { Bar, Quote } from './model.ts'

const east = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' })
export function stockBars(raw: any, symbol: string, now = Date.now()): Quote {
  if (raw.ticker !== symbol || !Array.isArray(raw.results)) throw Error('No Massive bars for ' + symbol)
  const bars: Bar[] = []
  for (const row of raw.results) {
    const { t, o, h, l, c, v } = row
    if (
      ![t, o, h, l, c, v].every(Number.isFinite) ||
      t > now ||
      t <= (bars.at(-1)?.t ?? 0) ||
      l <= 0 ||
      v < 0 ||
      l > Math.min(o, c) ||
      h < Math.max(o, c)
    )
      continue
    bars.push({ t, date: east.format(t), o, h, l, c, v, a: null })
  }
  if (!bars.length) throw Error('No valid Massive bars for ' + symbol)
  const sessions = new Set([...new Set(bars.map((b) => b.date))].slice(-30))
  return {
    symbol,
    name: symbol,
    currency: 'USD',
    exchange: 'US',
    zone: 'America/New_York',
    kind: 'EQUITY',
    bars: bars.filter((b) => sessions.has(b.date)),
    actions: [],
    source: 'Massive',
    asof: bars.at(-1)!.t,
    fetched: now,
    partial: now < bars.at(-1)!.t + 900000,
  }
}

// Intraday data is separate from daily adjusted returns and never used for matching.
export class Massive {
  private key = ''
  private requests: number[] = []
  private cache = new Map<string, Promise<Quote>>()
  private version = 0
  configure(key: string) {
    this.key = key.trim()
    this.version++
    this.cache.clear()
  }
  status() {
    return { configured: !!this.key, version: this.version }
  }
  async get(s: string, request = fetch) {
    if (!this.key) throw Error('Set a session key in GSA → Data Connections → Massive Stocks')
    if (!/^[A-Z][A-Z0-9.]{0,14}$/.test(s)) throw Error('Massive Stocks supports US symbols only')
    const cached = this.cache.get(s)
    if (cached) return cached
    const now = Date.now()
    this.requests = this.requests.filter((t) => now - t < 60000)
    if (this.requests.length >= 5) throw Error('Five requests in the past minute. Retry in a minute.')
    this.requests.push(now)
    const from = east.format(now - 45 * 86400000),
      to = east.format(now)
    const url =
      'https://api.massive.com/v2/aggs/ticker/' +
      encodeURIComponent(s) +
      '/range/15/minute/' +
      from +
      '/' +
      to +
      '?adjusted=true&sort=asc&limit=50000'
    const version = this.version
    const job = (async () => {
      const r = await request(url, {
        headers: { Authorization: 'Bearer ' + this.key },
        redirect: 'error',
        signal: AbortSignal.timeout(14000),
      }).catch(() => {
        throw Error('Massive connection failed')
      })
      if (!r.ok)
        throw Error(
          'Massive HTTP ' +
            r.status +
            (r.status === 401 || r.status === 403 ? ' · check key and stock entitlements' : ''),
        )
      const data = await r.json().catch(() => {
        throw Error('Invalid response from Massive')
      })
      if (version !== this.version) throw Error('Session changed. Refresh the chart.')
      return stockBars(data, s)
    })()
    this.cache.set(s, job)
    const clear = () => {
      if (this.cache.get(s) === job) this.cache.delete(s)
    }
    try {
      return await job
    } catch (e) {
      clear()
      throw e
    } finally {
      setTimeout(clear, 60000).unref()
    }
  }
}
