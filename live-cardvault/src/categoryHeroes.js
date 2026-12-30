// Rotating category-tile hero backgrounds (Travis, Dec 30 2026):
// each app load/refresh, every category tile gets a different card
// front as its background (Yu-Gi-Oh! might be Blue-Eyes one load,
// Dark Magician the next). Rights-safe: only images the beta surface
// may display (T0-T3, never T4/kill-switched) are eligible; tiles
// with no cleared hero keep their original CSS background.
import { canDisplayImage, effectiveRights } from './rights.js'

/** One seed per page load: refresh/leave-and-return rotates heroes,
 *  Home and Explore agree within the same load. */
export const LOAD_SEED = Math.floor(Math.random() * 2 ** 31)

export function heroHash(seed, slug) {
  let h = seed >>> 0
  const s = String(slug || '')
  for (let i = 0; i < s.length; i++) h = ((h * 31) + s.charCodeAt(i)) >>> 0
  h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); h ^= h >>> 16
  return h >>> 0
}

/** Where in the category to start sampling candidates this load. */
export function heroOffset(seed, slug, span = 400) {
  return heroHash(seed, slug) % span
}

/** Eligible heroes: beta-displayable only. T4 (listing-derived,
 *  One Piece SAMPLE fronts) and kill-switched slices never show. */
export function clearedHeroes(rows, killSwitches = []) {
  return (rows || []).filter((r) => {
    if (!r?.storage_path) return false
    const image = effectiveRights({ ...r, category: r.category || r.cards?.category })
    return canDisplayImage(image, 'beta', killSwitches)
  })
}

/** Iconic hero name patterns per category (Travis Dec 30): tile art
 * rotates among the faces of the category — basketball is Jordan
 * rookie / LeBron rookie / Curry rookie / Kobe rookie, Yu-Gi-Oh! is
 * Blue-Eyes / Dark Magician / Red-Eyes / Exodia, and so on. Sports
 * patterns are matched against rookie cards only. */
export const ICONIC_HEROES = Object.freeze({
  basketball: ['Michael Jordan', 'LeBron James', 'Stephen Curry', 'Kobe Bryant'],
  football: ['Tom Brady', 'Patrick Mahomes', 'Jerry Rice', 'Barry Sanders'],
  baseball: ['Mickey Mantle', 'Ken Griffey', 'Mike Trout', 'Shohei Ohtani'],
  hockey: ['Wayne Gretzky', 'Mario Lemieux', 'Connor McDavid', 'Sidney Crosby'],
  soccer: ['Lionel Messi', 'Cristiano Ronaldo', 'Kylian Mbapp', 'Erling Haaland'],
  pokemon: ['Charizard', 'Pikachu', 'Mewtwo', 'Umbreon'],
  magic: ['Black Lotus', 'Liliana', 'Jace', 'Ragavan'],
  yugioh: ['Blue-Eyes White Dragon', 'Dark Magician', 'Red-Eyes Black Dragon', 'Exodia'],
  lorcana: ['Elsa', 'Mickey Mouse', 'Maleficent', 'Stitch'],
  onepiece: ['Monkey D. Luffy', 'Roronoa Zoro', 'Nami', 'Portgas'],
  digimon: ['Agumon', 'Omnimon', 'WarGreymon', 'Gabumon'],
  'flesh-and-blood': ['Bravo', 'Dorinthea', 'Katsu', 'Azalea'],
  'star-wars': ['Luke Skywalker', 'Darth Vader', 'Mandalorian', 'Ahsoka'],
  'dragon-ball-masters': ['Son Goku', 'Vegeta', 'Broly', 'Frieza'],
  'dragon-ball-fusion-world': ['Son Goku', 'Vegeta', 'Broly', 'Gohan'],
  'dragon-ball-historical-ccg': ['Goku', 'Vegeta', 'Gohan', 'Piccolo'],
})
export const SPORT_SLUGS = ['basketball', 'football', 'baseball', 'hockey', 'soccer']

export function iconicPatterns(slug) {
  return ICONIC_HEROES[slug] || []
}

/** Pattern order rotated by this load's seed: a different icon leads
 * each refresh, the rest are fallbacks if its art is rights-gated. */
export function rotatedPatterns(seed, slug) {
  const pats = iconicPatterns(slug)
  if (!pats.length) return pats
  const start = heroHash(seed, slug) % pats.length
  return [...pats.slice(start), ...pats.slice(0, start)]
}

/** Pick this load's hero for a category from cleared candidates. */
export function pickHero(rows, seed, slug, killSwitches = []) {
  const pool = clearedHeroes(rows, killSwitches)
  if (!pool.length) return null
  return pool[heroHash(seed, slug) % pool.length]
}
