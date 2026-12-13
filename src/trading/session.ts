import { useSyncExternalStore } from 'react'
import type { TradingDesk } from './desk.ts'
export type View = ReturnType<TradingDesk['view']>
export const bridge = (window as any).webkit?.messageHandlers?.trading
let current: View | undefined = {
  account: '',
  at: 0,
  busy: false,
  stopped: false,
  expires: 0,
  block: '',
  notice: '',
  log: [],
  mark: undefined,
  mode: '',
  route: undefined,
  snapshot: undefined,
  limits: undefined,
}
export let failure = '',
  pending = false
const subscribers = new Set<() => void>()
const subscribe = (fn: () => void) => {
  subscribers.add(fn)
  return () => {
    subscribers.delete(fn)
  }
}
const update = () => subscribers.forEach((f) => f())
export const useBroker = () => useSyncExternalStore(subscribe, () => current)
export async function call(kind: string, params = {}) {
  if (!bridge || (pending && !['stop', 'disarm'].includes(kind))) return
  const manual = kind !== 'state'
  if (manual) {
    pending = true
    failure = ''
    current = current && { ...current }
    update()
  }
  try {
    const result = await bridge.postMessage({ kind, ...params })
    current = result.view
    if (result.error) failure = result.error
  } catch (e) {
    failure = String(e)
    current = current && { ...current }
  } finally {
    if (manual) pending = false
    update()
  }
}
export const status = (v: View) =>
  [v.mode, v.route, v.account, v.stopped ? 'STOPPED' : v.limits ? 'ARMED' : 'Disarmed'].join(' · ')
