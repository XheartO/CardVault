// CardSight free tier: 750 calls/month. Lookups pause at 90% so one busy
// beta day cannot burn the month. Shared by the Edge Function and the
// founder meter in the app.
export const DEFAULT_MONTHLY_CAP = 750
export const PAUSE_FRACTION = 0.9

export function monthlyCap(envValue) {
  const n = Math.floor(Number(envValue))
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MONTHLY_CAP
}
export function pauseAt(cap = DEFAULT_MONTHLY_CAP, fraction = PAUSE_FRACTION) {
  return Math.floor(cap * fraction)
}
export function quotaState({ calls = 0, cap = DEFAULT_MONTHLY_CAP, fraction = PAUSE_FRACTION } = {}) {
  const c = Math.max(0, Math.floor(Number(calls)) || 0)
  const pause = pauseAt(cap, fraction)
  const paused = c >= pause
  return {
    calls: c, cap, pauseAt: pause,
    remainingBeforePause: Math.max(0, pause - c),
    pct: Math.min(100, Math.round((c / cap) * 100)),
    paused,
    level: paused ? 'paused' : c >= cap * 0.75 ? 'warn' : 'ok',
  }
}
