// Phase 0 risk signals (migration 0042) — SHADOW MODE ONLY.
// The client only reports an install id + light fingerprint; scoring
// happens server-side and nothing is enforced. Reporting is
// fire-and-forget and must never block or break the app.
// No canvas/audio fingerprinting. Native IDFV/DeviceCheck/Play
// Integrity signals are a later phase; Capacitor webview inherits
// this web path for now.

export const RISK_INSTALL_KEY = 'iridesmint_install_id'

// Mirror of risk_signal_weight() in 0042 — server is the authority;
// this copy exists for tests/tuning visibility. Keep in sync.
export const RISK_SIGNAL_WEIGHTS = {
  payout: 100,
  phone: 70,
  device_token: 60,
  device_id: 45,
  email: 40,
  photo_hash: 40,
  cert: 40,
  install_id: 30,
  fingerprint: 15,
  address: 15,
  ip: 10,
}

const WEAK_TYPES = new Set(['address', 'ip', 'fingerprint'])

// Mirror of risk_shadow_score() in 0042.
export function scoreRiskMatches(matchedTypes = [], exempt = false) {
  let score = 0
  let strong = false
  for (const type of matchedTypes || []) {
    score += RISK_SIGNAL_WEIGHTS[type] || 0
    if (!WEAK_TYPES.has(type)) strong = true
  }
  // Mom rule: weak context signals alone never reach restrict.
  if (!strong) score = Math.min(score, 29)
  const wouldBeAction = exempt
    ? 'allow'
    : score >= 90 ? 'block'
      : score >= 75 ? 'restrict'
        : score >= 60 ? 'verify'
          : score >= 30 ? 'watch'
            : 'allow'
  return { score, wouldBeAction }
}

export function getInstallId(storage) {
  try {
    const store = storage
      || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!store) return null
    let id = store.getItem(RISK_INSTALL_KEY)
    if (!id || id.length < 8 || id.length > 128) {
      const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
      id = `web-${rand}`
      store.setItem(RISK_INSTALL_KEY, id)
    }
    return id
  } catch {
    return null
  }
}

// Light fingerprint from coarse, non-invasive attributes only.
export function buildFingerprint(env = {}) {
  const nav = env.navigator
    || (typeof navigator !== 'undefined' ? navigator : {})
  const scr = env.screen
    || (typeof screen !== 'undefined' ? screen : {})
  let timeZone = env.timeZone || ''
  if (!timeZone) {
    try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { timeZone = '' }
  }
  const parts = [
    nav.userAgent || '',
    nav.language || '',
    nav.hardwareConcurrency || '',
    nav.maxTouchPoints ?? '',
    scr.width && scr.height ? `${scr.width}x${scr.height}` : '',
    scr.colorDepth || '',
    timeZone,
  ]
  return parts.join('|').slice(0, 512)
}

// Fire-and-forget: resolves true/false, never throws.
export async function reportRiskSignals(send, context = 'session') {
  try {
    if (typeof send !== 'function') return false
    const installId = getInstallId()
    const fingerprint = buildFingerprint()
    if (!installId && !fingerprint) return false
    await send({ installId, fingerprint, context })
    return true
  } catch {
    return false
  }
}
