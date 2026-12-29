// Identify sounds (Travis, Dec 29): a card being identified plays a short
// synthesized chime, richer the more the card is worth. WebAudio only —
// no audio files, nothing licensed. Price pending / unknown value gets
// the base chime; we never guess a tier we don't have a price for.

export const SCAN_SOUND_KEY = 'iridesmint_scan_sound'

// Tiers by estimated value (USD headline estimate). Notes are
// [frequency Hz, start offset s, duration s, peak gain].
export const IDENTIFY_TIERS = [
  {
    id: 'base', label: 'Identified', minValue: 0,
    notes: [[659.25, 0, 0.18, 0.12], [880, 0.09, 0.24, 0.12]], // E5 -> A5 soft chime
  },
  {
    id: 'bright', label: '$10+ hit', minValue: 10,
    notes: [[1046.5, 0, 0.16, 0.13], [1318.5, 0.08, 0.16, 0.13], [1568, 0.16, 0.28, 0.14]], // C6 E6 G6
  },
  {
    id: 'sparkle', label: '$100+ sparkle', minValue: 100,
    notes: [
      [1046.5, 0, 0.14, 0.12], [1318.5, 0.07, 0.14, 0.12], [1568, 0.14, 0.14, 0.13],
      [2093, 0.21, 0.3, 0.14], [2637, 0.3, 0.34, 0.1],
    ], // rising arpeggio with a shimmer tail
  },
  {
    id: 'jackpot', label: '$1,000+ jackpot', minValue: 1000,
    notes: [
      [784, 0, 0.16, 0.14], [1046.5, 0.12, 0.16, 0.14], [1318.5, 0.24, 0.16, 0.15],
      [1568, 0.36, 0.4, 0.16], [2093, 0.48, 0.5, 0.13], [1568, 0.48, 0.5, 0.08],
      [2637, 0.62, 0.55, 0.1],
    ], // fanfare: climb, hold, sparkle on top
  },
]

export function tierForValue(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return IDENTIFY_TIERS[0] // price pending = base
  let tier = IDENTIFY_TIERS[0]
  for (const t of IDENTIFY_TIERS) if (n >= t.minValue) tier = t
  return tier
}

export function scanSoundEnabled(storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (!s) return true
    return s.getItem(SCAN_SOUND_KEY) !== 'off' // default on
  } catch { return true }
}

export function setScanSoundEnabled(enabled, storage) {
  try {
    const s = storage || (typeof localStorage !== 'undefined' ? localStorage : null)
    if (s) s.setItem(SCAN_SOUND_KEY, enabled ? 'on' : 'off')
  } catch { /* preference is best-effort */ }
  return !!enabled
}

let sharedCtx = null

// Play the tier chime for an estimated value. Returns the tier played, or
// null when muted/unavailable. Respects the in-app toggle; the device
// silent switch / media volume still govern audibility on the phone —
// WebAudio cannot (and should not) override them.
export function playIdentifySound(value, { storage, AudioContextCtor } = {}) {
  if (!scanSoundEnabled(storage)) return null
  const Ctor = AudioContextCtor
    || (typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null)
  if (!Ctor) return null
  const tier = tierForValue(value)
  try {
    if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new Ctor()
    const ctx = sharedCtx
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    const t0 = ctx.currentTime + 0.01
    for (const [freq, offset, dur, gain] of tier.notes) {
      const osc = ctx.createOscillator()
      const amp = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      amp.gain.setValueAtTime(0.0001, t0 + offset)
      amp.gain.exponentialRampToValueAtTime(gain, t0 + offset + 0.015)
      amp.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + dur)
      osc.connect(amp).connect(ctx.destination)
      osc.start(t0 + offset)
      osc.stop(t0 + offset + dur + 0.05)
    }
    return tier
  } catch { return null }
}
