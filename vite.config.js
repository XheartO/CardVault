import react from '@vitejs/plugin-react'

// CardVault — live Vite + React app, recovered Dec 3, 2026.
// Supabase credentials come from the environment at build time:
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
// In Vercel, set them in the project dashboard (Settings -> Environment
// Variables). Never commit real values. The anon key is client-safe by
// design, but it still belongs in environment variables, not in code.
// (The original local build read them from a worker .env file outside this
// app; that path does not exist in this repository, so the build now uses
// standard Vite environment variables instead.)

export default {
  plugins: [react()],
  server: { port: 5173 },
  preview: { port: 4173 },
}

// Dec 30: home category 4x4 grid — config touch busts stale Vercel build cache.

// Dec 30 grid deploy probe 2
