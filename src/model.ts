export const groups: Record<string, string> = {
  Americas: '^GSPC ^IXIC ^DJI ^RUT ^GSPTSE ^VIX',
  'Europe / Asia': '^FTSE ^GDAXI ^N225 ^HSI ^STOXX50E',
  'Rates & FX': '^TNX ^IRX EURUSD=X CAD=X JPY=X GBPUSD=X',
  Commodities: 'GC=F CL=F SI=F NG=F HG=F',
  Digital: 'BTC-USD ETH-USD',
  Equities: 'NVDA AAPL MSFT AMZN GOOGL META TSLA AVGO AMD JPM NFLX XOM',
  Funds: 'SPY QQQ IWM TLT GLD EFA HYG',
  Sectors: 'XLK XLF XLE XLV XLC XLY XLP XLU XLI XLB XLRE',
}
export const labels: Record<string, string> = {
  '^GSPC': 'S&P 500',
  '^IXIC': 'Nasdaq Composite',
  '^DJI': 'Dow Jones',
  '^RUT': 'Russell 2000',
  '^GSPTSE': 'S&P/TSX',
  '^VIX': 'CBOE VIX',
  '^FTSE': 'FTSE 100',
  '^GDAXI': 'DAX',
  '^N225': 'Nikkei 225',
  '^HSI': 'Hang Seng',
  '^STOXX50E': 'Euro Stoxx 50',
  '^TNX': 'US 10Y yield',
  '^IRX': 'US 13W bill',
  'EURUSD=X': 'EUR / USD',
  'CAD=X': 'USD / CAD',
  'JPY=X': 'USD / JPY',
  'GBPUSD=X': 'GBP / USD',
  'GC=F': 'Gold',
  'SI=F': 'Silver',
  'CL=F': 'WTI crude',
  'NG=F': 'Natural gas',
  'HG=F': 'Copper',
  'BTC-USD': 'Bitcoin',
  'ETH-USD': 'Ethereum',
  XLK: 'Technology',
  XLF: 'Financials',
  XLE: 'Energy',
  XLV: 'Health care',
  XLC: 'Communication',
  XLY: 'Discretionary',
  XLP: 'Staples',
  XLU: 'Utilities',
  XLI: 'Industrials',
  XLB: 'Materials',
  XLRE: 'Real estate',
}
export const views = {
  PERF: 'Strategy performance',
  'P&L': 'Profit and loss',
  PRES: 'Capital preservation',
  ATTR: 'Return attribution',
  BENCH: 'Benchmarks',
  DD: 'Drawdowns',
  EFF: 'Risk-adjusted returns',
  MC: 'Paired Monte Carlo',
  STRESS: 'Stress scenarios',
  COST: 'Trading costs',
  WEALTH: 'Wealth projection',
  EXPOSURE: 'Strategy risk',
}
export type View = keyof typeof views
export const functions = {
  WORLD: 'World markets',
  ECO: 'Economic calendar',
  BOC: 'Bank of Canada',
  BLS: 'US labor and prices',
  WB: 'World Bank indicators',
  COT: 'Futures positioning',
  FRED: 'FRED series',
  TAPE: 'IEX quotes',
  WIRE: 'Finnhub news',
  FMP: 'Company profile',
  ERN: 'Earnings calendar',
  RV: 'Relative valuation',
  CORR: 'Correlation matrix',
  GP: 'Price chart',
  GIP: 'Intraday chart',
  HP: 'Historical prices',
  DES: 'Security description',
  FA: 'Financial analysis',
  DVD: 'Corporate actions',
  FIL: 'SEC filings',
  NEWS: 'Security news',
  SECT: 'Sector performance',
  YC: 'US yield curve',
  WEI: 'World equity indices',
  FX: 'Currency monitor',
  MON: 'Watchlist',
  EQS: 'Equity screener',
  ...views,
  DEMO: 'Demo portfolio · Monte Carlo',
  PORT: 'Broker positions',
  RISK: 'Risk attribution',
  ALLOC: 'Allocation optimizer',
  SCEN: 'Stress testing',
  MDT: 'Investment mandate',
  TRADE: 'Broker execution',
  ORD: 'Simulator orders',
  EXEC: 'Paper execution',
  AUD: 'Audit trail',
  RLY: 'Relay · lead / lag',
  EQ: 'Equilibrium',
  FCST: 'Foresight',
  SHIFT: 'Overnight study',
  DNA: 'Factor exposures',
  LAB: 'Research lab',
  EVO: 'Experiment archive',
  HELP: 'Function directory',
  ALRT: 'Price alerts',
  DATA: 'Data connections',
}
export type Fn = keyof typeof functions
const aliases: Record<string, Fn> = {
  CN: 'NEWS',
  G: 'GP',
  W: 'WORLD',
  CHART: 'GP',
  POS: 'PORT',
  PNL: 'P&L',
  ACTIVE: 'PERF',
  YCRV: 'YC',
  TOP: 'NEWS',
  RELAY: 'RLY',
  OMS: 'TRADE',
  CONTAGION: 'DNA',
}
export const valid = (s: string) => typeof s === 'string' && /^[A-Z0-9^][A-Z0-9.=-]{0,20}$/.test(s)
export function command(input: string, current: string) {
  const p = input.trim().toUpperCase().replace(/<GO>$/, '').trim().split(/\s+/)
  const last = p.at(-1)!
  const fn = Object.hasOwn(functions, last) ? (last as Fn) : aliases[last]
  if (fn) p.pop()
  if (p.at(-1) === 'EQUITY') p.pop()
  if (p.length === 2 && p[1] === 'US') p.pop()
  if (p.length > 1 || (!fn && !p.length) || !valid(p[0] ?? current))
    throw Error('Use SYMBOL FUNCTION, e.g. NVDA GP')
  return { symbol: p[0] ?? current, fn: fn ?? ('GP' as Fn) }
}
export type Bar = {
  date: string
  t: number
  o: number
  h: number
  l: number
  c: number
  v: number | null
  a: number | null
}
export type Quote = {
  symbol: string
  name: string
  exchange: string
  currency: string
  zone: string
  kind: string
  asof: number
  source: string
  bars: Bar[]
  actions: { date: string; type: string; value: string }[]
  fetched: number
  error?: string
  partial?: boolean
}
export type Feed = Record<string, Quote | undefined>
export const last = (q?: Quote) => q?.bars.at(-1)?.c
export const change = (q?: Quote, n = 1) =>
  q && q.bars.length > n ? last(q)! / q.bars.at(-1 - n)!.c - 1 : undefined
export type Position = { symbol: string; qty: number; cost: number }
export const defaults = {
  cashFloor: 5,
  maxWeight: 40,
  maxOrder: 10000,
  turnover: 25,
  fee: 1,
  spread: 4,
  slippage: 3,
  clip: 100,
  threshold: 10,
  volTarget: 15,
  restricted: '',
  benchmark: 'SPY',
}
export type Rules = typeof defaults
export type Order = {
  id: string
  symbol: string
  side: 'BUY' | 'SELL'
  qty: number
  limit: number | null
  filled: number
  status: 'OPEN' | 'PARTIAL' | 'CANCELED' | 'FILLED' | 'REJECTED'
  reason: string
  created: number
}
export type Book = {
  snapshot?: boolean // legacy local imports, excluded from active books
  broker?: boolean
  id: string
  name: string
  cash: number
  realized: number
  positions: Position[]
  orders: Order[]
  rules: Rules
  version: number
  day: string
  traded: number
  rev: number
}
export const fresh = (name = 'Paper USD', cash = 100000): Book => ({
  id: crypto.randomUUID(),
  name,
  cash,
  realized: 0,
  positions: [],
  orders: [],
  rules: { ...defaults },
  version: 1,
  day: '',
  traded: 0,
  rev: 0,
})
export const openOrder = (o: Order) => ['PARTIAL', 'OPEN'].includes(o.status)
export function valuation(b: Book, feed: Feed) {
  const rows = b.positions.map((p) => {
    const q = feed[p.symbol],
      px = q?.currency === 'USD' && ['EQUITY', 'ETF'].includes(q.kind) && last(q)! > 0 ? last(q) : undefined
    return {
      ...p,
      px,
      value: px == null ? undefined : p.qty * px,
      pnl: px == null ? undefined : p.qty * (px - p.cost),
    }
  })
  const nav = rows.some((p) => p.value == null) ? undefined : rows.reduce((s, p) => s + p.value!, b.cash)
  return { rows, nav }
}
export const stale = (q?: Quote, now = Date.now()) =>
  !q || !!q.error || !(q.asof <= now + 60000 && q.asof > now - 96 * 3600000)
