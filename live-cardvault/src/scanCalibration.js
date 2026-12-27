// 0041 confidence calibration display helpers. Server computes the
// threshold (target >=98% precision, min 30 labeled samples, floor 0.82,
// ceiling 0.95, default 0.85); these mirror the bounds for display/tests.
export const CALIBRATION_DEFAULT = 0.85
export const CALIBRATION_FLOOR = 0.82
export const CALIBRATION_CEILING = 0.95
export const CALIBRATION_MIN_SAMPLES = 30

export function clampThreshold(t) {
  if (t == null || Number.isNaN(Number(t))) return CALIBRATION_DEFAULT
  return Math.min(CALIBRATION_CEILING, Math.max(CALIBRATION_FLOOR, Number(t)))
}

export function effectiveThreshold(calibrationRows, category) {
  const rows = Array.isArray(calibrationRows) ? calibrationRows : []
  const cat = rows.find((r) => r.category === category)
  if (cat?.threshold != null) return clampThreshold(cat.threshold)
  const global = rows.find((r) => r.category === '__global__')
  if (global?.threshold != null) return clampThreshold(global.threshold)
  return CALIBRATION_DEFAULT
}

export function calibrationLabel(row) {
  if (!row) return ''
  const name = row.category === '__global__' ? 'All categories' : row.category
  const acc = row.samples > 0
    ? `${Math.round((row.correct / row.samples) * 100)}% correct`
    : 'no labels yet'
  const thr = row.threshold != null
    ? `auto-accept ≥ ${Number(row.threshold).toFixed(2)}`
    : `auto-accept ≥ ${CALIBRATION_DEFAULT.toFixed(2)} (default, needs ${CALIBRATION_MIN_SAMPLES} labels)`
  return `${name}: ${row.samples} labeled, ${acc}, ${thr}`
}

export function bucketLabel(bucket) {
  if (!bucket || !bucket.n) return null
  const pct = bucket.accuracy != null ? `${Math.round(bucket.accuracy * 100)}%` : '—'
  return `${Number(bucket.lo).toFixed(2)}–${Number(bucket.hi).toFixed(2)}: ${bucket.correct}/${bucket.n} (${pct})`
}
