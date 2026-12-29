// IridesMint seasons config (Dec 29, 2026).
// Season Zero is CURRENT until public open (Travis direction Dec 28).
// Season 1 "Season of the Pharaoh" is built as tease/locked surface only:
// no launch date, no countdown date, no purchasable packs.
export const SEASONS = [
  { id: 'season-zero', number: 0, name: 'Season Zero', theme: 'Founding beta', status: 'current' },
  { id: 'season-1-pharaoh', number: 1, name: 'Season of the Pharaoh', theme: 'Egyptian', status: 'locked',
    tagline: 'Something golden is sealed in the tomb…', spotlightTitle: 'Treasures of the Tomb' },
]
export const currentSeason = () => SEASONS.find((s) => s.status === 'current')
export const nextSeason = () => SEASONS.find((s) => s.status === 'locked') || null
// Current members hold the Season Zero badge; Pharaoh badge is locked for everyone.
export const seasonBadgesFor = () => SEASONS.map((s) => ({
  ...s, earned: s.status === 'current', locked: s.status !== 'current',
}))
