// IridesMint Season Zero — original mythical-creature exclusive set.
// Pure data/logic. Pulls are rolled server-side (migration 0019); this file
// mirrors the seeded card codes/rarities for display and tests.

export const SEASON_ZERO_SET = [
  // Common (12)
  ['verdant-sprite', 'Verdant Sprite', 'Common', 'sprite', 'Verdant', ['#34d399', '#a7f3d0', '#065f46'], 'It pollinates flowers that only bloom under a mint-green moon.'],
  ['moonmoth', 'Moonmoth', 'Common', 'moth', 'Lunar', ['#c4b5fd', '#f5d0fe', '#4c1d95'], 'Its wings carry a map of last night’s sky.'],
  ['emberkit', 'Emberkit', 'Common', 'fox', 'Ember', ['#fb923c', '#fde68a', '#7c2d12'], 'A playful spark-fox whose tail never quite goes out.'],
  ['tidepool-nymph', 'Tidepool Nymph', 'Common', 'sprite', 'Tide', ['#38bdf8', '#a5f3fc', '#075985'], 'She collects reflections and trades them for shells.'],
  ['stoneback-tortoise', 'Stoneback Tortoise', 'Common', 'tortoise', 'Stone', ['#a8a29e', '#d6d3d1', '#44403c'], 'Moss, patience, and a shell older than the shoreline.'],
  ['gloomcap-fungi', 'Gloomcap Fungi', 'Common', 'fungi', 'Gloom', ['#a78bfa', '#67e8f9', '#312e81'], 'It glows brightest where the forest is quietest.'],
  ['sparkfin-minnow', 'Sparkfin Minnow', 'Common', 'fish', 'Spark', ['#facc15', '#67e8f9', '#155e75'], 'A whole school can light a river bend for one heartbeat.'],
  ['duskbat', 'Duskbat', 'Common', 'bat', 'Dusk', ['#818cf8', '#f0abfc', '#1e1b4b'], 'It hears colors and navigates by violet echoes.'],
  ['bramble-imp', 'Bramble Imp', 'Common', 'imp', 'Bramble', ['#4ade80', '#fde68a', '#365314'], 'Mischief, thorns, and an unreasonable love of berries.'],
  ['frostpetal-hare', 'Frostpetal Hare', 'Common', 'hare', 'Frost', ['#bae6fd', '#fbcfe8', '#0369a1'], 'Every hop leaves a flower made of snow.'],
  ['coppercoil-serpent', 'Coppercoil Serpent', 'Common', 'serpent', 'Copper', ['#f59e0b', '#fca5a5', '#78350f'], 'Warm scales, bright eyes, and a rattle like loose change.'],
  ['lantern-jelly', 'Lantern Jelly', 'Common', 'jelly', 'Lantern', ['#f472b6', '#67e8f9', '#581c87'], 'It drifts through midnight water carrying tiny dawns.'],
  // Rare (9)
  ['prism-shard', 'Prism Shard', 'Rare', 'gem', 'Prism', ['#e879f9', '#67e8f9', '#701a75'], 'A splinter of captured rainbow that hums near other Shards.'],
  ['lunar-kitsune', 'Lunar Kitsune', 'Rare', 'fox', 'Lunar', ['#93c5fd', '#f5d0fe', '#1d4ed8'], 'Nine tails, one moon, and a secret for every phase.'],
  ['tide-serpent', 'Tide Serpent', 'Rare', 'serpent', 'Tide', ['#2dd4bf', '#93c5fd', '#134e4a'], 'Sailors follow its wake when the stars go missing.'],
  ['obsidian-stag', 'Obsidian Stag', 'Rare', 'stag', 'Obsidian', ['#64748b', '#c4b5fd', '#0f172a'], 'Its antlers branch like black lightning.'],
  ['solar-moth', 'Solar Moth', 'Rare', 'moth', 'Solar', ['#fbbf24', '#fb7185', '#92400e'], 'It circles the sun in dreams and wakes up glowing.'],
  ['thornback-drake', 'Thornback Drake', 'Rare', 'drake', 'Thorn', ['#22c55e', '#facc15', '#14532d'], 'A garden with wings and absolutely no patience.'],
  ['mistral-roc', 'Mistral Roc', 'Rare', 'roc', 'Mistral', ['#7dd3fc', '#e0e7ff', '#075985'], 'One wingbeat can rearrange a week of weather.'],
  ['gravebloom-dryad', 'Gravebloom Dryad', 'Rare', 'dryad', 'Bloom', ['#86efac', '#f9a8d4', '#3b0764'], 'She plants bright flowers where old stories ended.'],
  ['crystalback-wolf', 'Crystalback Wolf', 'Rare', 'wolf', 'Crystal', ['#a5f3fc', '#c4b5fd', '#155e75'], 'Its howl refracts into a chorus of smaller howls.'],
  // Holo (6)
  ['ember-phoenix', 'Ember Phoenix', 'Holo', 'phoenix', 'Ember', ['#f97316', '#fde68a', '#991b1b'], 'Every ending is just kindling with better lighting.'],
  ['aurora-seraph', 'Aurora Seraph', 'Holo', 'seraph', 'Aurora', ['#67e8f9', '#f0abfc', '#312e81'], 'A ribbon of northern light that learned to fly.'],
  ['voidglass-leviathan', 'Voidglass Leviathan', 'Holo', 'leviathan', 'Void', ['#8b5cf6', '#22d3ee', '#020617'], 'It swims through the dark between stars.'],
  ['starforge-golem', 'Starforge Golem', 'Holo', 'golem', 'Starforge', ['#f59e0b', '#a78bfa', '#451a03'], 'Built from a collapsed star and stubbornness.'],
  ['celestial-kirin', 'Celestial Kirin', 'Holo', 'kirin', 'Celestial', ['#fde68a', '#67e8f9', '#7c2d12'], 'It appears only where luck is about to change.'],
  ['nightmare-bloom', 'Nightmare Bloom', 'Holo', 'bloom', 'Nightmare', ['#e879f9', '#818cf8', '#500724'], 'Beautiful, impossible, and best admired from far away.'],
  // Ultra (3)
  ['starforge-gem', 'Starforge Gem', 'Ultra', 'gem', 'Starforge', ['#818cf8', '#f0abfc', '#1e1b4b'], 'A gem cut by gravity at the heart of a newborn star.'],
  ['chrono-wyrm', 'Chrono Wyrm', 'Ultra', 'wyrm', 'Chrono', ['#facc15', '#38bdf8', '#422006'], 'It sheds minutes the way other wyrms shed scales.'],
  ['eclipse-chimera', 'Eclipse Chimera', 'Ultra', 'chimera', 'Eclipse', ['#f472b6', '#facc15', '#111827'], 'Three silhouettes share one shadow during an eclipse.'],
  // Mythic (2)
  ['aurora-wyrm', 'Aurora Wyrm', 'Mythic', 'wyrm', 'Aurora', ['#22d3ee', '#e879f9', '#172554'], 'The first light of Season Zero, coiled into a living rainbow.'],
  ['iridescent-sovereign', 'Iridescent Sovereign', 'Mythic', 'sovereign', 'Iridescent', ['#34d399', '#e879f9', '#052e16'], 'Leaf, crown, and prism in one impossible creature.'],
].map(([code, name, rarity, archetype, element, palette, lore], i) => ({
  code, name, rarity, archetype, element, palette, lore,
  number: String(i + 1).padStart(3, '0'),
  setCode: 'SZ0',
}))

export const SEASON_ZERO_BY_CODE = Object.fromEntries(SEASON_ZERO_SET.map((c) => [c.code, c]))

export const RARITY_ORDER = ['Common', 'Rare', 'Holo', 'Ultra', 'Mythic']
export const RARITY_ODDS = { Common: 62, Rare: 24, Holo: 10, Ultra: 3, Mythic: 1 }
export const FIRST_PACK_GUARANTEE_ODDS = { Holo: 80, Ultra: 16, Mythic: 4 }
export const DUPLICATE_SHARDS = { Common: 2, Rare: 5, Holo: 12, Ultra: 30, Mythic: 75 }
export const SHARD_PACK_COST = 50
export const PACK_CARD_COUNT = 5

export function rarityRank(rarity) { return RARITY_ORDER.indexOf(rarity) }
export function setCompletion(inventory = []) {
  const owned = new Set((inventory || []).map((row) => row.card_code || row.code).filter((code) => SEASON_ZERO_BY_CODE[code]))
  return { owned: owned.size, total: SEASON_ZERO_SET.length, pct: Math.round((owned.size / SEASON_ZERO_SET.length) * 100) }
}
export function variantLabel(variant) {
  if (variant === 'og') return '🍃 OG variant'
  if (variant === 'beta') return '🧪 Beta variant'
  return 'Standard'
}
