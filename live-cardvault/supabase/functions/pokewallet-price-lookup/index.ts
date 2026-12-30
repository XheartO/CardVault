// PokéWallet price lookup — server-side only (Dec 30, 2026).
// Digimon + Flesh and Blood exact-finish market prices from the
// PokéWallet FREE tier, single-card endpoint only. The API key lives
// in the POKEWALLET_API_KEY Edge Function secret and never ships to
// the client. No key => 503 not_configured and zero PokéWallet calls:
// the app keeps showing stored observations or honest Price pending
// (and may fall back to CardSight exactly as before this source).
//
// Flow mirrors cardsight-price-lookup: member enqueues a
// price_lookup_job (0022, deduped/cached 12h server-side), then calls
// this function with the job id. We verify the caller owns the job,
// resolve the exact card, price the exact selected finish, cache
// observations, and complete the job. A finish PokéWallet does not
// price separately completes no_source — never a borrowed variant.
import { fetchPokeWalletPrice, isPokeWalletCategory, PokeWalletGate } from "./pokewallet.js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const POKEWALLET_KEY = Deno.env.get("POKEWALLET_API_KEY") || "";

// Warm-isolate cache/pacing/hourly budget (free tier 100/hr). The
// durable cache is price_observations + the 12h job dedupe.
const gate = new PokeWalletGate();

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function rest(path: string, init: RequestInit = {}, key = SERVICE_KEY) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1${path}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`,
      "Content-Type": "application/json", Prefer: "return=representation",
      ...(init.headers || {}) },
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

const isValidUuid = (v: unknown) =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  // Gated disabled until Travis adds the free key as a function
  // secret (docs/POKEWALLET.md). No account, no spend, no calls.
  if (!POKEWALLET_KEY) return json({ status: "not_configured",
    detail: "POKEWALLET_API_KEY secret not set on this function" }, 503);

  const auth = req.headers.get("Authorization") || "";
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`,
    { headers: { apikey: SERVICE_KEY, Authorization: auth } });
  if (!userRes.ok) return json({ error: "sign_in_required" }, 401);
  const user = await userRes.json();

  // Invite-only beta: non-admitted accounts must not burn free-tier
  // quota (same gate as CardSight).
  const cfgQ = await rest(`/founding_config?id=eq.1&select=invite_only`);
  if (cfgQ.data?.[0]?.invite_only) {
    const profQ = await rest(`/profiles?id=eq.${user.id}&select=beta_admitted_at`);
    if (!profQ.data?.[0]?.beta_admitted_at)
      return json({ error: "invite_required" }, 403);
  }
  if (user.is_anonymous) return json({ error: "invite_required" }, 403);

  const { job_id } = await req.json().catch(() => ({}));
  if (!isValidUuid(job_id)) return json({ error: "job_id_required" }, 400);

  const jobQ = await rest(`/price_lookup_jobs?id=eq.${job_id}&select=*`);
  const job = jobQ.data?.[0];
  if (!job || job.requested_by !== user.id) return json({ error: "job_not_found" }, 404);
  if (["done", "no_source", "failed"].includes(job.status))
    return json({ job_id, status: job.status, already_completed: true });

  const cardQ = await rest(`/cards?id=eq.${job.card_id}&select=id,category,name,subject_name,card_number,set_name,metadata`);
  const card = cardQ.data?.[0];
  if (!card) return json({ error: "card_not_found" }, 404);
  let variant = null;
  if (job.variant_id) {
    const vQ = await rest(`/card_variants?id=eq.${job.variant_id}&select=id,variant_name,finish,is_default`);
    variant = vQ.data?.[0] || null;
  }

  const complete = async (status: string, attempts: unknown, inserted = 0, error: string | null = null) => {
    await rest(`/price_lookup_jobs?id=eq.${job_id}`, { method: "PATCH",
      body: JSON.stringify({ status, attempts, error,
        completed_at: new Date().toISOString(),
        result: { observations_inserted: inserted, via: "pokewallet_edge" } }) });
    return json({ job_id, status, observations_inserted: inserted });
  };

  if (!isPokeWalletCategory(card.category))
    return complete("no_source",
      [{ source: "pokewallet", outcome: "category_not_covered", category: card.category }]);

  try {
    const result = await fetchPokeWalletPrice(card, variant,
      { apiKey: POKEWALLET_KEY, gate });
    if (result.status === "not_configured")
      return json({ status: "not_configured" }, 503);
    if (!result.observations.length)
      return complete(result.status === "failed" ? "failed" : "no_source",
        result.attempts, 0,
        result.status === "failed" ? "pokewallet lookup failed" : null);

    const rows = result.observations.map((r: any) => ({
      card_id: job.card_id, variant_id: job.variant_id,
      source: r.source, sale_price: r.sale_price, currency: r.currency,
      observed_at: r.observed_at || new Date().toISOString(),
      source_record_id: r.source_record_id, source_url: r.source_url || null,
      sale_type: r.sale_type, condition: r.condition,
      grade_company: null, grade: null, is_verified: false,
    }));
    // Dedupe against already-cached PokéWallet records for this
    // card/variant (daily source_record_id makes re-runs idempotent).
    const existing = await rest(
      `/price_observations?card_id=eq.${job.card_id}&source=like.pokewallet*&select=source_record_id,variant_id&limit=1000`);
    const seen = new Set((existing.data || [])
      .filter((r: any) => (r.variant_id || null) === (job.variant_id || null))
      .map((r: any) => r.source_record_id));
    const fresh = rows.filter((r: any) => !seen.has(r.source_record_id));
    if (fresh.length) {
      const ins = await rest("/price_observations", { method: "POST", body: JSON.stringify(fresh) });
      if (ins.status >= 300) throw new Error(`insert_failed_${ins.status}`);
    }
    return complete("done", result.attempts, fresh.length);
  } catch (e) {
    return complete("failed",
      [{ source: "pokewallet", outcome: `fetch_error:${(e as Error).message}` }],
      0, "pokewallet lookup failed");
  }
});
