// Travis Dec 27, 2026: "My handles and my handles only."
// Hard allowlist — exactly these two usernames get the iridescent
// handle effect. No generic founder/OG/beta styling, no other user.
export const IRIDESCENT_HANDLES = Object.freeze(['starboytravi', 'xhearto'])

export function cleanUsername(username) {
  return String(username || '').trim().replace(/^@+/, '')
}

export function isIridescentHandle(username) {
  return IRIDESCENT_HANDLES.includes(cleanUsername(username).toLowerCase())
}

/** Split plain text (e.g. a marketplace alert body) so exact mentions
 * of Travis's two handles can be wrapped, and nothing else. Returns
 * [{ text, iridescent }] segments preserving the original casing. */
export function splitIridescentMentions(text) {
  const source = String(text ?? '')
  const pattern = /@(starboytravi|xhearto)\b/gi
  const parts = []
  let last = 0
  for (const match of source.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: source.slice(last, match.index), iridescent: false })
    parts.push({ text: match[0], iridescent: true })
    last = match.index + match[0].length
  }
  if (last < source.length) parts.push({ text: source.slice(last), iridescent: false })
  return parts.length ? parts : [{ text: source, iridescent: false }]
}
