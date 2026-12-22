// Pure camera-frame quality guidance. Input is RGBA pixel data from a small
// downscaled canvas sample of the guide area; no image leaves the device.
export function analyzeFrameQuality(data, width, height) {
  if (!data?.length || !width || !height) return { level: 'unknown', message: 'Line the card up inside the frame' }
  const lum = new Float32Array(width * height)
  let sum = 0, glare = 0, dark = 0
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
    lum[p] = y; sum += y
    if (y > 242) glare += 1
    if (y < 28) dark += 1
  }
  const n = lum.length
  const mean = sum / n
  let edge = 0, edgeN = 0
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const p = y * width + x
      edge += Math.abs(lum[p] - lum[p - 1]) + Math.abs(lum[p] - lum[p - width])
      edgeN += 1
    }
  }
  const sharpness = edgeN ? edge / edgeN : 0
  const glarePct = glare / n
  const darkPct = dark / n
  const metrics = { mean, sharpness, glarePct, darkPct }
  if (mean < 55 || darkPct > 0.55) return { level: 'poor', code: 'dark', message: 'Too dark — add light or tap flash', ...metrics }
  if (glarePct > 0.16) return { level: 'poor', code: 'glare', message: 'Glare detected — tilt the card slightly', ...metrics }
  if (mean > 225) return { level: 'poor', code: 'bright', message: 'Too bright — move out of direct light', ...metrics }
  if (sharpness < 4.5) return { level: 'poor', code: 'blur', message: 'Looks blurry — hold steady and move closer', ...metrics }
  if (sharpness < 8) return { level: 'fair', code: 'distance', message: 'Fill the frame with the card, straight-on', ...metrics }
  return { level: 'good', code: 'good', message: 'Looks good — tap capture', ...metrics }
}

export function catalogCategoryLabel(visibleCount, totalCount) {
  if (!Number.isFinite(visibleCount)) return 'categories — updating live as new sets land'
  if (Number.isFinite(totalCount) && totalCount > visibleCount) {
    return `${visibleCount} categories with cards (${totalCount} total) — updating live as new sets land`
  }
  return `${visibleCount} categories — updating live as new sets land`
}
