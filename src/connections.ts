import { Massive } from './massive.ts'
import { points, series } from './series.ts'

export const sources = ['massive', 'fred', 'fmp', 'finnhub', 'alpaca'] as const
type Provider = (typeof sources)[number]
type State = { configured: boolean; version: number; checked?: number; error?: string }
type Cache = { expires: number; promise: Promise<any> }
export type ConnectionState = Record<Provider, State>
class DataError extends Error {}
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const symbol = /^[A-Z][A-Z0-9.\-]{0,14}$/
function need(ok: unknown, message: string): asserts ok {
  if (!ok) throw new DataError(message)
}
async function get(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(13000), redirect: 'error' })
  need(
    response.ok,
    'HTTP ' +
      response.status +
      ([401, 403].includes(response.status)
        ? ' · check API key and plan'
        : response.status === 429
          ? ' · provider rate limit'
          : ''),
  )
  return response.json()
}
export function financials(parts: any[][], s: string) {
  const rows: Record<string, Record<string, number>> = {}
  const currencies = new Set<string>()
  const fields: Record<string, string> = {
    revenue: 'TotalRevenue',
    costOfRevenue: 'CostOfRevenue',
    grossProfit: 'GrossProfit',
    researchAndDevelopmentExpenses: 'ResearchAndDevelopment',
    operatingIncome: 'OperatingIncome',
    netIncome: 'NetIncome',
    epsDiluted: 'DilutedEPS',
    operatingCashFlow: 'OperatingCashFlow',
    capitalExpenditure: 'CapitalExpenditure',
    freeCashFlow: 'FreeCashFlow',
    cashAndCashEquivalents: 'CashAndCashEquivalents',
    totalAssets: 'TotalAssets',
    totalDebt: 'TotalDebt',
    totalStockholdersEquity: 'StockholdersEquity',
    weightedAverageShsOut: 'WeightedAverageShares',
  }
  for (const part of parts) {
    need(Array.isArray(part) && part.length, 'Statement unavailable on this plan.')
    for (const x of part) {
      need(
        x.symbol === s && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.reportedCurrency,
        'Mismatched financial statement.',
      )
      currencies.add(x.reportedCurrency)
      const values = (rows[x.date] ??= {})
      for (const [field, name] of Object.entries(fields))
        if (Number.isFinite(x[field])) values[name] = x[field]
    }
  }
  need(
    currencies.size === 1 && Object.values(rows).some((x) => Object.keys(x).length),
    'Missing or mixed statement currencies.',
  )
  return { source: 'Financial Modeling Prep', units: [...currencies][0], rows }
}
export class Connections {
  private massive = new Massive()
  private credentials = new Map<Provider, string[]>()
  private cache = new Map<string, Cache>()
  private calls = new Map<Provider, number[]>()
  private states = Object.fromEntries(
    sources.map((k) => [k, { configured: false, version: 0 }]),
  ) as ConnectionState
  status() {
    return structuredClone(this.states)
  }
  configure(provider: Provider, values: string[]) {
    need(sources.includes(provider) && Array.isArray(values), 'Unknown provider.')
    need(
      !values.length ||
        (values.length === (provider === 'alpaca' ? 2 : 1) &&
          values.every((x) => typeof x === 'string' && /^[!-~]{1,512}$/.test(x))),
      'Invalid credential format.',
    )
    if (provider === 'massive') this.massive.configure(values[0] || '')
    if (values.length) this.credentials.set(provider, [...values])
    else this.credentials.delete(provider)
    this.states[provider] = { configured: !!values.length, version: this.states[provider].version + 1 }
    for (const key of this.cache.keys()) if (key.startsWith(provider + ':')) this.cache.delete(key)
  }
  async read(kind: string, id: string) {
    const provider =
      kind === 'profile' || kind === 'fmpAnnual' || kind === 'fmpQuarterly' ? 'fmp' : (kind as Provider)
    need(sources.includes(provider), 'Unknown data operation.')
    const auth = this.credentials.get(provider),
      state = this.states[provider]
    need(auth, 'Set ' + provider + ' in GSA → Data Connections.')
    need(typeof id === 'string' && id.length <= 256, 'Invalid query.')
    if (provider === 'fred') need(/^[A-Z0-9_]{1,48}$/.test(id), 'Enter a FRED series ID.')
    else if (provider === 'alpaca')
      need(
        id.split(',').length <= 16 && id.split(',').every((s) => symbol.test(s)),
        'Select up to 16 US symbols.',
      )
    else need(symbol.test(id), 'Select a US listing.')
    const now = Date.now(),
      key = [provider, kind, id].join(':')
    const cached = this.cache.get(key)
    if (cached && cached.expires > now) return cached.promise
    const calls = (this.calls.get(provider) || []).filter((n) => now - n < 60000)
    const count = kind.startsWith('fmp') ? 3 : 1
    need(calls.length + count <= (provider === 'massive' ? 5 : 30), 'Local request limit. Retry in a minute.')
    this.calls.set(provider, calls.concat(Array(count).fill(now)))
    const ttl = { alpaca: 5000, finnhub: 300000, fred: 1800000, fmp: 21600000, massive: 60000 }[provider]
    const promise = this.request(kind, id, auth)
      .then((data) => {
        need(this.states[provider] === state, 'Data connection changed. Refresh.')
        state.checked = Date.now()
        delete state.error
        return { ...data, fetched: state.checked }
      })
      .catch((e) => {
        const reason =
          e instanceof DataError || (provider === 'massive' && e instanceof Error)
            ? e.message
            : 'Provider unavailable or invalid response.'
        state.error = reason
        state.checked = Date.now()
        if (this.states[provider] === state) this.cache.delete(key)
        throw Error(reason)
      })
    this.cache.set(key, { expires: now + ttl, promise })
    if (this.cache.size > 200) this.cache.delete(this.cache.keys().next().value!)
    return promise
  }
  private async request(kind: string, s: string, [key, secret]: string[]) {
    if (kind === 'massive') return this.massive.get(s)
    if (kind === 'fred') {
      const data = await get(
        'https://api.stlouisfed.org/fred/series/observations?' +
          new URLSearchParams({
            series_id: s,
            file_type: 'json',
            api_key: key,
            sort_order: 'desc',
            limit: '600',
          }),
      )
      return series('Federal Reserve Bank of St. Louis · FRED', [
        { id: s, name: s, points: points(data.observations.map((x: any) => [x.date, x.value])) },
      ])
    }
    if (kind === 'finnhub') {
      const now = Date.now()
      const items = await get(
        'https://finnhub.io/api/v1/company-news?' +
          new URLSearchParams({ symbol: s, from: iso(now - 7 * 86400000), to: iso(now) }),
        { 'X-Finnhub-Token': key },
      )
      need(Array.isArray(items), 'No news access.')
      const news = items
        .filter(
          (n) =>
            typeof n.headline === 'string' &&
            typeof n.url === 'string' &&
            n.url.startsWith('https://') &&
            Number.isFinite(n.datetime) &&
            n.datetime > 0 &&
            n.datetime <= now / 1000 + 300,
        )
        .map((n) => ({
          title: n.headline,
          url: n.url,
          source: String(n.source || 'Finnhub'),
          t: n.datetime * 1000,
        }))
        .sort((a, b) => b.t - a.t)
      return { source: 'Finnhub · prior 7 days', news }
    }
    if (kind === 'alpaca') {
      const data = await get(
        'https://data.alpaca.markets/v2/stocks/snapshots?' + new URLSearchParams({ symbols: s, feed: 'iex' }),
        { 'APCA-API-KEY-ID': key, 'APCA-API-SECRET-KEY': secret },
      )
      const rows = s.split(',').map((symbol) => {
        const x = data[symbol],
          q = x?.latestQuote,
          t = x?.latestTrade
        const positive = (v: any) => (Number.isFinite(v) && v > 0 ? v : null)
        return {
          symbol,
          bid: positive(q?.bp),
          ask: positive(q?.ap),
          at: Date.parse(q?.t) || null,
          last: positive(t?.p),
          trade: Date.parse(t?.t) || null,
          volume: positive(x?.dailyBar?.v),
          previous: positive(x?.prevDailyBar?.c),
        }
      })
      need(
        rows.some((x) => x.last || x.bid || x.ask),
        'No IEX quotes or trades returned.',
      )
      return { source: 'Alpaca · IEX only · USD', rows }
    }
    const fmp = (path: string) =>
      get(
        'https://financialmodelingprep.com/stable/' +
          path +
          '?' +
          new URLSearchParams({
            symbol: s,
            apikey: key,
            ...(path === 'profile'
              ? {}
              : { period: kind === 'fmpQuarterly' ? 'quarter' : 'annual', limit: '5' }),
          }),
      )
    if (kind === 'profile') {
      const [x] = await fmp('profile')
      need(x?.symbol === s, 'Profile unavailable for ' + s)
      const fields = [
        'companyName',
        'exchange',
        'sector',
        'industry',
        'country',
        'currency',
        'marketCap',
        'enterpriseValue',
        'beta',
        'averageVolume',
        'fullTimeEmployees',
        'ipoDate',
        'ceo',
        'description',
      ]
      return {
        source: 'Financial Modeling Prep',
        rows: fields
          .filter((k) => typeof x[k] === 'string' || Number.isFinite(x[k]))
          .map((k) => ({ field: k, value: x[k] })),
      }
    }
    need(kind === 'fmpAnnual' || kind === 'fmpQuarterly', 'Unsupported FMP request.')
    return financials(
      await Promise.all(['income-statement', 'balance-sheet-statement', 'cash-flow-statement'].map(fmp)),
      s,
    )
  }
}
