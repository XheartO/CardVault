import { SEASON_BADGE, SEASON_BANNER, TOMB_PACK } from './seasonAssets.js'
import { nextSeason, seasonBadgesFor } from './seasons.js'
import './season-pharaoh.css'

// Season of the Pharaoh tease surfaces (Preview build Dec 29).
// Locked/coming-soon only: no date, no purchasable pack, Season Zero stays current.
export function SeasonTeaseBanner() {
  const s = nextSeason()
  if (!s) return null
  return (
    <section className="pharaoh-banner" aria-label={`${s.name} coming soon`}>
      <img src={SEASON_BANNER} alt="" loading="lazy" />
      <div className="pharaoh-banner-text">
        <span className="pharaoh-kicker">Season 1 · Coming soon</span>
        <h2>{s.name}</h2>
        <p>{s.tagline} Season Zero is the founding era — it never comes back.</p>
      </div>
      <img className="pharaoh-badge-img" src={SEASON_BADGE} alt="Season of the Pharaoh badge" loading="lazy" />
    </section>
  )
}

export function TreasuresOfTheTomb() {
  const s = nextSeason()
  if (!s) return null
  return (
    <section className="pharaoh-tomb" aria-label="Treasures of the Tomb coming soon">
      <img src={TOMB_PACK} alt="Sealed tomb pack" loading="lazy" />
      <div>
        <span className="pharaoh-kicker">Spotlight · Coming soon</span>
        <h2>{s.spotlightTitle}</h2>
        <p>The tomb pack stays sealed until Season 1 opens. No dates, no spoilers — just know Season Zero members were here first.</p>
        <span className="pharaoh-locked-pill">🔒 Sealed</span>
      </div>
    </section>
  )
}

export function SeasonBadges() {
  return (
    <section className="pharaoh-badges" aria-label="Season badges">
      <h3>Season badges</h3>
      <div className="pharaoh-badge-row">
        {seasonBadgesFor().map((b) => (
          <div key={b.id} className={`pharaoh-badge-card${b.locked ? ' locked' : ''}`}>
            {b.id === 'season-1-pharaoh'
              ? <img src={SEASON_BADGE} alt="" loading="lazy" />
              : <span className="pharaoh-zero-mark" aria-hidden="true">0</span>}
            <b>{b.name}</b>
            <small>{b.earned ? 'Earned · founding era' : '🔒 Locked · coming soon'}</small>
          </div>
        ))}
      </div>
    </section>
  )
}
