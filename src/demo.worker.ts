import { analyze, assets, panel, type Profile } from './demo.ts'
import type { Quote } from './model.ts'
async function load(refresh: boolean) {
  const quotes = await Promise.all(
    assets.map(async ([s]) => {
      const response = await fetch('/data?kind=history&s=' + s + (refresh ? '&refresh=1' : ''), {
        headers: { 'X-GSA': 'terminal' },
      })
      const q = await response.json()
      if (!response.ok) throw Error(s + ' · ' + (q.failure || 'History unavailable'))
      return q as Quote
    }),
  )
  const p = panel(quotes)
  const warnings = quotes.filter((q) => q.error).map((q) => q.symbol + ' cached')
  if (Date.now() - Date.parse(p.dates.at(-1)!) > 5 * 86400000) warnings.push('Stale sample')
  return { p, warnings }
}
let pending: ReturnType<typeof load> | undefined
self.onmessage = async ({
  data,
}: {
  data: { profile: Profile; years: number; refresh: boolean; id: number }
}) => {
  const { profile, years, refresh, id } = data
  try {
    if (refresh || !pending) pending = load(refresh)
    const { p, warnings } = await pending
    self.postMessage({ id, report: analyze(p, profile, years), warnings })
  } catch (e) {
    pending = undefined
    self.postMessage({ id, error: e instanceof Error ? e.message : 'Unable to run simulation' })
  }
}
