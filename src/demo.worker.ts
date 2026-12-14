import { analyze, assets, panel, type Profile } from './demo.ts'
import { performance, sectorCodes } from './performance.ts'
import type { Quote } from './model.ts'
async function load(refresh: boolean, active: boolean) {
  const results = await Promise.all(
    [...assets.map(([s]) => s), ...(active ? ['QQQ', ...sectorCodes] : [])].map(async (s, index) => {
      try {
        const response = await fetch('/data?kind=history&s=' + s + (refresh ? '&refresh=1' : ''), {
          headers: { 'X-GSA': 'terminal' },
        })
        const q = await response.json()
        if (!response.ok) throw Error(s + ' · ' + (q.failure || 'History unavailable'))
        return q as Quote
      } catch (e) {
        if (index < assets.length) throw Error(s + ' history unavailable')
        return undefined
      }
    }),
  )
  const quotes = results.filter((q): q is Quote => !!q)
  const p = panel(quotes)
  const warnings = quotes.filter((q) => q.error).map((q) => q.symbol + ' cached')
  if (Date.now() - Date.parse(p.dates.at(-1)!) > 5 * 86400000) warnings.push('Stale sample')
  return { p, warnings, quotes }
}
let pending: ReturnType<typeof load> | undefined
self.onmessage = async ({
  data,
}: {
  data: { profile: Profile; years: number; refresh: boolean; id: number; active?: boolean; multiple?: number }
}) => {
  const { profile, years, refresh, id, active = false, multiple = 1 } = data
  try {
    if (refresh || !pending) pending = load(refresh, active)
    const { p, warnings, quotes } = await pending
    self.postMessage({
      id,
      report: active ? performance(p, quotes, profile, years, multiple) : analyze(p, profile, years),
      warnings,
    })
  } catch (e) {
    pending = undefined
    self.postMessage({ id, error: e instanceof Error ? e.message : 'Unable to run simulation' })
  }
}
