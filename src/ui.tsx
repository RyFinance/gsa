import React, { createContext, useContext, useState, useEffect } from 'react'
import { type Book, type Feed, type Fn } from './model.ts'
import type { ConnectionState } from './connections.ts'
export type State = {
  connections?: ConnectionState
  secContact?: boolean
  massive?: { configured: boolean; version: number }
  books: Book[]
  halt: boolean
  events: any[]
  now: number
}
export type Context = {
  feed: Feed
  errors: Record<string, string>
  state: State
  b: Book
  act: (x: any) => Promise<boolean>
  selectBook: (id: string) => void
  run: (x: string, newTab?: boolean) => void
  pick: (s: string) => void
  need: (s: string, refresh?: boolean) => void
  watch: string[]
  star: (s: string) => void
  alerts: Alert[]
  setAlerts: (a: Alert[]) => void
  epoch: number
  toast: (s: string) => void
  online: boolean
}
export type Alert = { s: string; above: boolean; price: number }
export const Desk = createContext<Context>(null!)
export const useDesk = () => useContext(Desk)
export const num = (n?: number | null, d = 2) =>
  n == null || !isFinite(n)
    ? '—'
    : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
export const compact = (x?: number | null) =>
  x == null || !isFinite(x)
    ? '—'
    : x.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export const signed = (v?: number, d = 2) =>
  v == null ? '—' : !isFinite(v) ? '—' : (v > 0 ? '+' : '') + num(v, d)
export const pct = (v?: number, d = 2) => (v == null || !isFinite(v) ? '—' : signed(v * 100, d) + '%')
export const pc = (v?: number, d = 2) => (v == null || !isFinite(v) ? '—' : num(v * 100, d) + '%')
export const tone = (v?: number) => (v && v > 0 ? 'up' : v && v < 0 ? 'dn' : '')
export const stamp = (t: number) => new Date(t).toISOString().replace('T', ' ').slice(0, 16)
export const flags = (f: Fn) =>
  [
    'TRADE',
    'FMP',
    'TAPE',
    'WIRE',
    'RV',
    'CORR',
    'GP',
    'GIP',
    'HP',
    'DES',
    'FA',
    'DVD',
    'NEWS',
    'FIL',
    'RLY',
    'EQ',
    'FCST',
    'SHIFT',
    'LAB',
    'ORD',
  ].includes(f)
export function useSaved<T>(key: string, start: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, set] = useState<T>(() => JSON.parse(localStorage.getItem('gsa.' + key) ?? 'null') ?? start)
  useEffect(() => {
    localStorage.setItem('gsa.' + key, JSON.stringify(value))
  }, [key, value])
  return [value, set]
}
export async function api(path: string, x?: any) {
  const res = await fetch(path, {
    method: x ? 'POST' : 'GET',
    headers: { 'X-GSA': 'terminal', 'Content-Type': 'application/json' },
    body: x ? JSON.stringify(x) : undefined,
  })
  if (!res.ok) throw Error((await res.json().catch(() => null))?.failure || 'Local service unavailable')
  return res.json()
}
export async function dataset(kind: string, s: string, refresh = false) {
  const bridge = (window as any).webkit?.messageHandlers?.trading
  if (
    bridge &&
    ['massive', 'fmpAnnual', 'fmpQuarterly', 'profile', 'fred', 'alpaca', 'finnhub'].includes(kind)
  ) {
    const response = await bridge.postMessage({ kind: 'research', dataset: kind, symbol: s })
    if (response.error) throw Error(response.error)
    return response.data
  }
  return api('/data?kind=' + kind + '&s=' + encodeURIComponent(s) + (refresh ? '&refresh=1' : ''))
}
export function useData(kind: string, s: string, session = 0) {
  const { epoch, state } = useDesk()
  const provider = kind === 'profile' || kind.startsWith('fmp') ? 'fmp' : kind
  const version = ['filings', 'xbrl'].includes(provider)
    ? state.secContact
    : state.connections?.[provider as keyof ConnectionState]?.version
  const key = [kind, s, epoch, session, version].join(':')
  const [r, set] = useState<any>({})
  useEffect(() => {
    if (!kind) return
    let live = true
    dataset(kind, s)
      .then((data) => live && set({ key, data }))
      .catch((e) => live && set({ key, error: e.message }))
    return () => {
      live = false
    }
  }, [key])
  return r.key === key ? r : {}
}
export function Empty({ children }: { children?: React.ReactNode }) {
  return <div className="empty">{children || 'Retrieving observations…'}</div>
}
export function Nav({ items, s = '' }: { items: Fn[]; s?: string }) {
  const { run } = useDesk()
  return (
    <>
      {items.map((f) => (
        <button key={f} className="link" onClick={() => run(s + ' ' + f)}>
          {f}
        </button>
      ))}
    </>
  )
}
export function Source({ d }: { d: any }) {
  return (
    <div className="source">
      {d.source} · retrieved {stamp(d.fetched)} UTC {d.error && <b className="dn">Cached · {d.error}</b>}
    </div>
  )
}
export function Spark({
  values,
  color,
  w = 82,
  h = 22,
}: {
  values: number[]
  color?: string
  w?: number
  h?: number
}) {
  const high = Math.max(...values),
    low = Math.min(...values)
  return (
    <svg className="spark" width={w} height={h} viewBox={'0 0 ' + w + ' ' + h} preserveAspectRatio="none">
      <polyline
        fill="none"
        stroke={color || 'currentColor'}
        strokeWidth="1.35"
        points={values
          .map((v, i) =>
            [
              1 + (i * (w - 2)) / Math.max(1, values.length - 1),
              h - 2 - ((v - low) * (h - 4)) / (high - low || 1),
            ].join(','),
          )
          .join(' ')}
      />
    </svg>
  )
}
export function download(name: string, content: string) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(new Blob([content], { type: 'text/plain' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
export function csv(node: HTMLElement, name: string) {
  const rows = [...node.querySelectorAll('tr')].map((row) =>
    [...row.cells]
      .map((c) => {
        let v = c.innerText.trim()
        if (/^[=@]|^[+-][^0-9.]/.test(v)) v = "'" + v
        return '"' + v.replaceAll('"', '""') + '"'
      })
      .join(','),
  )
  if (rows.length) download(name + '.csv', rows.join('\r\n'))
  return !!rows.length
}
export function Tabs({ items, value, set }: { items: string[]; value: string; set: (s: string) => void }) {
  return (
    <>
      {items.map((v) => (
        <button key={v} className={v === value ? 'chosen' : ''} onClick={() => set(v)}>
          {v}
        </button>
      ))}
    </>
  )
}
