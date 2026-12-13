import { publicData } from './public.ts'
import { XMLParser } from 'fast-xml-parser'
import { type Bar, type Quote, valid } from './model.ts'
import { setTimeout as pause } from 'node:timers/promises'
const root = 'https://query1.finance.yahoo.com/'
let next = 0
async function request(url: string) {
  const sec = url.includes('.sec.gov/')
  const contact = process.env.GSA_SEC_CONTACT
  if (sec && !contact)
    throw Error('Set SEC contact in GSA → Data Connections. Public search is linked below.')
  const delay = Math.max(0, next - Date.now())
  next = Date.now() + delay + 230
  await pause(delay)
  const attempt = () =>
    fetch(url, {
      redirect: sec ? 'error' : 'follow',
      headers: sec ? { 'User-Agent': 'RyFinance GSA ' + contact } : {},
      signal: AbortSignal.timeout(url.includes('nasdaq.com') ? 16000 : 8500),
    })
  let r: Response
  try {
    r = await attempt()
  } catch {
    await pause(1250)
    r = await attempt()
  }
  if (r.status >= 500) {
    await pause(1700)
    r = await attempt()
  }
  if (!r.ok) throw Error('Provider HTTP ' + r.status)
  return r
}
const json = async (url: string): Promise<any> => (await request(url)).json()
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
export function normalize(raw: any, s: string, intra = false): Quote {
  const x = raw.chart?.result?.[0],
    m = x?.meta
  if (
    !m ||
    !(
      m.symbol.toUpperCase() === s ||
      (s === 'CAD=X' && m.symbol === 'USDCAD=X') ||
      (s === 'JPY=X' && m.symbol === 'USDJPY=X')
    )
  )
    throw Error('No matching price history for ' + s)
  const zone = m.exchangeTimezoneName || 'UTC'
  const dt = new Intl.DateTimeFormat('sv-SE', { timeZone: zone })
  const p = x.indicators.quote[0],
    adj = x.indicators.adjclose?.[0]?.adjclose
  const bars: Bar[] = []
  for (const [i, sec] of x.timestamp.entries()) {
    const t = sec * 1000,
      o = p.open[i],
      h = p.high[i],
      l = p.low[i],
      c = p.close[i],
      a = adj?.[i],
      date = dt.format(t)
    if (
      ![o, h, l, c].every((v) => Number.isFinite(v)) ||
      h < Math.max(o, c) ||
      l > Math.min(o, c) ||
      t > Date.now() + 60000
    )
      continue
    if (!intra && bars.at(-1)?.date === date) bars.pop()
    if (t <= (bars.at(-1)?.t ?? 0)) continue
    bars.push({ date, t, o, h, l, c, v: p.volume?.[i] ?? null, a: a > 0 ? a : null })
  }
  if (!bars.length) throw Error('No valid observations')
  const actions = Object.values(x.events || {})
    .flatMap((g: any) =>
      Object.values(g).map((a: any) => ({
        date: dt.format(a.date * 1000),
        type: a.splitRatio ? 'Split' : a.amount != null ? 'Distribution' : 'Event',
        value: String(a.splitRatio ?? a.amount),
      })),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
  const session = m.currentTradingPeriod?.regular
  const reported = Number(m.regularMarketTime) * 1000
  const asof =
    intra || !Number.isFinite(reported) || dt.format(reported) !== bars.at(-1)!.date
      ? bars.at(-1)!.t
      : reported
  return {
    symbol: s,
    name: m.longName || m.shortName || s,
    exchange: m.fullExchangeName || m.exchangeName,
    kind: m.instrumentType,
    currency: m.currency,
    zone,
    asof,
    bars,
    actions,
    source: 'Yahoo Finance',
    fetched: Date.now(),
    partial:
      !!session && Date.now() < session.end * 1000 && bars.at(-1)!.date === dt.format(session.start * 1000),
  }
}
export const fields = [
  'OperatingRevenue',
  'TotalRevenue',
  'CostOfRevenue',
  'GrossProfit',
  'ResearchAndDevelopment',
  'OperatingIncome',
  'NetIncome',
  'DilutedEPS',
  'OperatingCashFlow',
  'CapitalExpenditure',
  'FreeCashFlow',
  'CashAndCashEquivalents',
  'TotalAssets',
  'TotalDebt',
  'StockholdersEquity',
  'OrdinarySharesNumber',
]
async function statements(s: string, freq: string) {
  const types = fields.map((k) => freq + k).join(',')
  const r = await json(
    root +
      'ws/fundamentals-timeseries/v1/finance/timeseries/' +
      s +
      '?symbol=' +
      s +
      '&type=' +
      types +
      '&period1=1451606400&period2=' +
      Math.floor(Date.now() / 1000),
  )
  const rows: Record<string, Record<string, number>> = {}
  const units = new Set<string>()
  for (const g of r.timeseries.result) {
    const type = g.meta.type[0]
    for (const row of g[type] || []) {
      if (row?.reportedValue?.raw == null) continue
      if (row.currencyCode) units.add(row.currencyCode)
      ;(rows[row.asOfDate] ??= {})[type.slice(freq.length)] = row.reportedValue.raw
    }
  }
  if (!Object.keys(rows).length || units.size > 1) throw Error('No comparable statements available')
  return { rows, units: [...units][0] || 'Unspecified', source: 'Yahoo Finance' }
}
async function curve() {
  const r = await request(
    'https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=' +
      new Date().getUTCFullYear(),
  )
  const data = new XMLParser({ removeNSPrefix: true }).parse(await r.text())
  const rows = [data.feed.entry]
    .flat()
    .map((e: any) => e.content.properties)
    .map((r: any) => ({
      date: r.NEW_DATE.slice(0, 10),
      ...Object.fromEntries(
        Object.entries(r).filter(([k, v]) => /^BC_\d+(MONTH|YEAR)$/.test(k) && typeof v === 'number'),
      ),
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  if (!rows.length) throw Error('No Treasury observations available.')
  return { rows, source: 'US Treasury' }
}
let directory: Promise<any> | undefined
async function cikFor(s: string) {
  if (/^\d{1,10}$/.test(s)) return Number(s)
  directory ??= json('https://www.sec.gov/files/company_tickers_exchange.json').catch((e) => {
    directory = undefined
    throw e
  })
  const cik = (await directory).data.find((x: any) => x[2] === s)?.[0]
  if (!cik) throw Error('No SEC mapping')
  return Number(cik)
}
export function annualFacts(data: any) {
  const tags: Record<string, string[]> = {
    TotalRevenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
    GrossProfit: ['GrossProfit'],
    OperatingIncome: ['OperatingIncomeLoss'],
    NetIncome: ['NetIncomeLoss'],
    DilutedEPS: ['EarningsPerShareDiluted'],
    OperatingCashFlow: ['NetCashProvidedByUsedInOperatingActivities'],
    CapitalExpenditure: ['PaymentsToAcquirePropertyPlantAndEquipment'],
    TotalAssets: ['Assets'],
    CashAndCashEquivalents: ['CashAndCashEquivalentsAtCarryingValue'],
    StockholdersEquity: ['StockholdersEquity'],
  }
  const rows: Record<string, Record<string, number>> = {},
    revisions = new Map<string, string>()
  const gaap = data.facts?.['us-gaap']
  for (const [label, names] of Object.entries(tags)) {
    const instant = ['TotalAssets', 'CashAndCashEquivalents', 'StockholdersEquity'].includes(label)
    for (const name of names) {
      for (const fact of gaap?.[name]?.units?.[label === 'DilutedEPS' ? 'USD/shares' : 'USD'] || []) {
        const days = (Date.parse(fact.end) - Date.parse(fact.start)) / 86400000
        if (
          !['10-K', '10-K/A'].includes(fact.form) ||
          fact.fp !== 'FY' ||
          !Number.isFinite(fact.val) ||
          !/^\d{4}-\d\d-\d\d$/.test(fact.end)
        )
          continue
        if (instant ? !!fact.start : !(days >= 350 && days <= 378)) continue
        const key = fact.end + label
        if ((revisions.get(key) || '') >= fact.filed) continue
        revisions.set(key, fact.filed)
        ;(rows[fact.end] ??= {})[label] = label === 'CapitalExpenditure' ? -fact.val : fact.val
      }
    }
  }
  const dates = Object.keys(rows)
    .filter((k) => rows[k].NetIncome != null || rows[k].TotalRevenue != null)
    .sort()
    .reverse()
    .slice(0, 8)
  if (!dates.length) throw Error('No comparable annual US GAAP company facts.')
  return {
    source: 'SEC EDGAR · annual XBRL · latest filings',
    units: 'USD',
    rows: Object.fromEntries(dates.map((k) => [k, rows[k]])),
  }
}
async function submissions(cik: number) {
  const a = await json('https://data.sec.gov/submissions/CIK' + String(cik).padStart(10, '0') + '.json')
  const x = a.filings.recent
  return {
    source: 'SEC EDGAR',
    name: a.name,
    sic: a.sicDescription,
    rows: x.form.slice(0, 1000).map((form: string, i: number) => ({
      form,
      date: x.filingDate[i],
      report: x.reportDate[i],
      url:
        'https://www.sec.gov/Archives/edgar/data/' +
        cik +
        '/' +
        x.accessionNumber[i].replaceAll('-', '') +
        '/' +
        x.primaryDocument[i],
    })),
  }
}
export async function provide(kind: string, s: string): Promise<any> {
  if (!valid(s)) throw Error('Invalid instrument')
  const key = encodeURIComponent(s)
  switch (kind) {
    case 'history':
    case 'daily':
    case 'intra': {
      const intra = kind === 'intra'
      return normalize(
        await json(
          root +
            'v8/finance/chart/' +
            key +
            '?' +
            (intra
              ? 'range=1mo&interval=15m&includePrePost=true'
              : 'range=' + (kind === 'history' ? '10y' : '2y') + '&interval=1d&events=div%2Csplits'),
        ),
        s,
        intra,
      )
    }
    case 'search': {
      const d = await json(root + 'v1/finance/search?q=' + key)
      return {
        source: 'Yahoo Finance',
        matches: d.quotes.filter((q: any) => valid(q.symbol)),
        news: d.news
          .filter((n: any) => n.link?.startsWith('https://'))
          .map((n: any) => ({
            title: n.title,
            url: n.link,
            source: n.publisher,
            t: n.providerPublishTime * 1000,
            date: iso(n.providerPublishTime * 1000),
          })),
      }
    }
    case 'annual':
    case 'quarterly':
      return statements(key, kind)
    case 'boc':
    case 'bls':
    case 'cot':
    case 'wb':
      return publicData(kind, s, json)
    case 'filings':
      return submissions(await cikFor(s))
    case 'xbrl': {
      const cik = await cikFor(s)
      return annualFacts(
        await json(
          'https://data.sec.gov/api/xbrl/companyfacts/CIK' + String(cik).padStart(10, '0') + '.json',
        ),
      )
    }
    case 'earnings': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw Error('Select a date')
      const value = await json('https://api.nasdaq.com/api/calendar/earnings?date=' + s)
      if (!value.data) throw Error('Earnings schedule unavailable')
      return { source: 'Nasdaq · ' + value.data.asOf, rows: value.data.rows || [] }
    }
    case 'economy': {
      const text = await (await request('https://www.bls.gov/schedule/news_release/bls.ics')).text()
      const rows = text
        .replace(/\r?\n[ \t]/g, '')
        .split('BEGIN:VEVENT')
        .slice(1)
        .flatMap((event) => {
          const match = event.match(/DTSTART;TZID=US-Eastern:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/),
            name = event.match(/SUMMARY:([^\r\n]+)/)?.[1]
          if (!match || !name) return []
          const [, y, m, d, h, min] = match
          return [{ date: [y, m, d].join('-'), time: h + ':' + min, name: name.replaceAll('\\,', ',') }]
        })
      if (!rows.length) throw Error('No BLS schedule available')
      return { source: 'US BLS', rows }
    }
    case 'curve':
      return curve()
    default:
      throw Error('Unsupported provider')
  }
}
