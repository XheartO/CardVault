import { cleanUsername, isIridescentHandle, splitIridescentMentions } from './iridescentHandle.js'

/** Render an @handle. Only Travis's two handles (@starboytravi and
 * @xhearto, hard allowlist in iridescentHandle.js) get the animated
 * iridescent gradient; every other handle renders plain, unchanged.
 * The text node itself stays the real handle for accessibility. */
export function HandleText({ username, className = '', fallback = null }) {
  const clean = cleanUsername(username)
  if (!clean) return fallback
  if (isIridescentHandle(clean)) {
    return <span className={`iridescent-handle${className ? ` ${className}` : ''}`}>@{clean}</span>
  }
  return <span className={className || undefined}>@{clean}</span>
}

/** Render a person's name: display name if they have one, else their
 * handle. When the person is Travis (allowlisted handle) and a display
 * name is shown, his iridescent handle rides along beside it so it is
 * visible in messages, offers, deals and posts too. Pass
 * showHandle={false} where a handle line already appears separately. */
export function PersonName({ profile, fallback = 'Collector', showHandle = true }) {
  const username = cleanUsername(profile?.username)
  if (profile?.display_name) {
    return (
      <>
        {profile.display_name}
        {showHandle && isIridescentHandle(username) && (
          <> <HandleText username={username} className="person-handle-inline" /></>
        )}
      </>
    )
  }
  if (username) return <HandleText username={username} />
  return fallback
}

/** Plain-text surfaces (marketplace alert title/body, status messages):
 * wrap exact @starboytravi / @xhearto mentions only. */
export function IridescentMentions({ text }) {
  return (
    <>
      {splitIridescentMentions(text).map((part, i) => (
        part.iridescent
          ? <span key={i} className="iridescent-handle">{part.text}</span>
          : <span key={i}>{part.text}</span>
      ))}
    </>
  )
}
