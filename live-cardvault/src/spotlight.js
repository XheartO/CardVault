// Spotlight pool — curated icons across the catalog, verified present in the
// live catalog Dec 18, 2026 (name search per entry; zero-result names dropped).
// Entries resolve live at load (set lookup or player identify); prices are
// always fetched live, never hardcoded. Only today's rotation is resolved,
// so Home never fires lookups for the whole pool.
export const SPOTLIGHT_POOL = [
  // Basketball icons
  { manufacturer: 'Fleer', seasonYear: 1986, number: '57', label: 'Michael Jordan rookie', category: 'basketball' },
  { manufacturer: 'Topps', setName: 'Topps Chrome Basketball', seasonYear: 1996, number: '138', label: 'Kobe Bryant rookie', category: 'basketball' },
  { manufacturer: 'Panini', setName: 'Prizm Basketball', seasonYear: 2012, number: '1', label: 'LeBron James', category: 'basketball' },
  { manufacturer: 'Topps', setName: 'Topps Basketball', seasonYear: 1996, number: '138', label: 'Kobe Bryant rookie', category: 'basketball' },
  { player: 'Stephen Curry', label: 'Stephen Curry', category: 'basketball' },
  { player: 'Giannis Antetokounmpo', label: 'Giannis Antetokounmpo', category: 'basketball' },
  { player: 'Luka Doncic', label: 'Luka Doncic', category: 'basketball' },
  { player: 'Victor Wembanyama', label: 'Victor Wembanyama', category: 'basketball' },
  { player: "Shaquille O'Neal", label: "Shaquille O'Neal", category: 'basketball' },
  { player: 'Tim Duncan', label: 'Tim Duncan', category: 'basketball' },
  { player: 'Kevin Durant', label: 'Kevin Durant', category: 'basketball' },
  { player: 'Anthony Edwards', label: 'Anthony Edwards', category: 'basketball' },
  // Pokémon
  { player: 'Charizard', label: 'Charizard', category: 'pokemon' },
  { player: 'Pikachu', label: 'Pikachu', category: 'pokemon' },
  { player: 'Mewtwo', label: 'Mewtwo', category: 'pokemon' },
  { player: 'Umbreon', label: 'Umbreon', category: 'pokemon' },
  { player: 'Rayquaza', label: 'Rayquaza', category: 'pokemon' },
  { player: 'Gengar', label: 'Gengar', category: 'pokemon' },
  { player: 'Lugia', label: 'Lugia', category: 'pokemon' },
  // Magic
  { player: 'Black Lotus', label: 'Black Lotus', category: 'magic' },
  { player: 'Lightning Bolt', label: 'Lightning Bolt', category: 'magic' },
  { player: 'Ragavan', label: 'Ragavan, Nimble Pilferer', category: 'magic' },
  { player: 'Sheoldred', label: 'Sheoldred, the Apocalypse', category: 'magic' },
  { player: 'The One Ring', label: 'The One Ring', category: 'magic' },
  // One Piece
  { player: 'Luffy', label: 'Monkey.D.Luffy', category: 'onepiece' },
  { player: 'Roronoa Zoro', label: 'Roronoa Zoro', category: 'onepiece' },
  { player: 'Nami', label: 'Nami', category: 'onepiece' },
  { player: 'Shanks', label: 'Shanks', category: 'onepiece' },
  // Star Wars
  { player: 'Darth Vader', label: 'Darth Vader', category: 'star-wars' },
  { player: 'Luke Skywalker', label: 'Luke Skywalker', category: 'star-wars' },
  { player: 'Ahsoka Tano', label: 'Ahsoka Tano', category: 'star-wars' },
  // Other categories in catalog
  { player: 'Dark Magician', label: 'Dark Magician', category: 'yugioh' },
  { player: 'Blue-Eyes White Dragon', label: 'Blue-Eyes White Dragon', category: 'yugioh' },
  { player: 'Agumon', label: 'Agumon', category: 'digimon' },
  { player: 'Elsa', label: 'Elsa', category: 'lorcana' },
  { player: 'Wayne Gretzky', label: 'Wayne Gretzky', category: 'hockey' },
  { player: 'Lionel Messi', label: 'Lionel Messi', category: 'soccer' },
  { player: 'Cristiano Ronaldo', label: 'Cristiano Ronaldo', category: 'soccer' },
]

function hashSeed(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

function mulberry32(seed) {
  let a = seed
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Today's Spotlight: date-seeded shuffle (stable within the day, changes
 * day to day), category-diverse — at most 3 per category in the pick. */
export function todaysSpotlight(date = new Date(), count = 8, pool = SPOTLIGHT_POOL) {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  const rand = mulberry32(hashSeed(`iridesmint-spotlight-${key}`))
  const shuffled = [...pool]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  const picked = []
  const perCat = {}
  for (const entry of shuffled) {
    if (picked.length >= count) break
    if ((perCat[entry.category] || 0) >= 3) continue
    picked.push(entry)
    perCat[entry.category] = (perCat[entry.category] || 0) + 1
  }
  // Top up if the category cap starved the pick (small pools in tests).
  for (const entry of shuffled) {
    if (picked.length >= count) break
    if (!picked.includes(entry)) picked.push(entry)
  }
  return picked
}
