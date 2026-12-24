// CardSight price lookup — server-side only (Dec 21, 2026).
// The CardSight API key lives in the CARDSIGHT_API_KEY Edge Function
// secret and never ships to the client. Flow: member enqueues a
// price_lookup_job (0022), then calls this function with the job id.
// We verify the caller owns the job, search CardSight for an exact
// catalog match, fetch pricing, cache raw auction observations, and
// complete the job. Free tier: 750 calls/mo, 4 req/sec — at most
// 2 calls per job, deduped/cached 12h by request_price_lookup.
import { baseRawPool, isBadTitle, isValidUuid, looksParallel, toObservations } from "./classify.js";
import { monthlyCap, pauseAt } from "./quota.js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CARDSIGHT_KEY = Deno.env.get("CARDSIGHT_API_KEY") || "";
// Free tier is 750/mo; lookups pause at 90% (migration 0030 counts the calls).
const PAUSE_AT = pauseAt(monthlyCap(Deno.env.get("CARDSIGHT_MONTHLY_CAP")));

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

const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Graded records: grade words are expected; lots/reprints/proxies are not.
const BAD_GRADED_TITLE = /\blot\b|reprint|proxy|custom|damaged/i;

// Reserve one API call against the monthly budget BEFORE making it. If the
// counter cannot be reached we fail CLOSED (Claude Dec 24, 2026) so the
// free tier is never overrun; migration 0030's counter is live.
async function reserveCall(): Promise<{ allowed: boolean; calls?: number }> {
  try {
    const r = await rest("/rpc/bump_cardsight_usage", { method: "POST",
      body: JSON.stringify({ p_calls: 1, p_pause_at: PAUSE_AT }) });
    if (r.status >= 300 || !r.data) return { allowed: false };
    return { allowed: r.data.allowed !== false, calls: r.data.calls };
  } catch { return { allowed: false }; }
}

async function cardsight(path: string, params: Record<string, string>) {
  const url = `https://api.cardsight.ai${path}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { "X-API-Key": CARDSIGHT_KEY, Accept: "application/json" } });
  if (!res.ok) throw new Error(`cardsight_http_${res.status}`);
  return res.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!CARDSIGHT_KEY) return json({ status: "not_configured",
    detail: "CARDSIGHT_API_KEY secret not set on this function" }, 503);

  const auth = req.headers.get("Authorization") || "";
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`,
    { headers: { apikey: SERVICE_KEY, Authorization: auth } });
  if (!userRes.ok) return json({ error: "sign_in_required" }, 401);
  const user = await userRes.json();

  // Invite-only beta: non-admitted accounts must not burn CardSight
  // quota (migration 0037 also gates request_price_lookup). When
  // invite_only is off (public launch) any secured account may price.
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

  const cardQ = await rest(`/cards?id=eq.${job.card_id}&select=id,category,name,subject_name,card_number,set_name,year,metadata`);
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
        result: { observations_inserted: inserted, via: "cardsight_edge" } }) });
    return json({ job_id, status, observations_inserted: inserted });
  };

  try {
    const q = [card.year, card.set_name, card.subject_name || card.name, card.card_number]
      .filter(Boolean).join(" ");
    const q1 = await reserveCall();
    if (!q1.allowed) return json({ status: "quota_paused", calls: q1.calls, pause_at: PAUSE_AT }, 503);
    const search = await cardsight("/v1/catalog/search", { q, take: "10" });
    const name = norm(card.subject_name || card.name), number = norm(card.card_number);
    const year = String(card.year || "").slice(0, 4);
    const setTokens = norm(card.set_name).split(" ")
      .filter((t) => t && !["basketball","football","baseball","hockey","soccer","set","base"].includes(t));
    const match = (search.results || []).find((r: any) =>
      r.type === "card" && norm(r.name) === name && norm(r.cardNumber) === number &&
      (!year || String(r.year || "").startsWith(year)) &&
      (!setTokens.length || setTokens.some((t) => norm(`${r.releaseName} ${r.setName}`).includes(t)))); // M9: tighten only with real CardSight samples
    if (!match) return complete("no_source",
      [{ source: "cardsight", outcome: "no_exact_match", query: q }]);

    const vname = norm(variant?.variant_name || variant?.finish);
    const isDefault = !variant || variant.is_default || ["", "base", "normal", "default"].includes(vname);
    const params: Record<string, string> = { period: "90d" };
    if (isDefault) params.parallel_id = "null";
    const q2 = await reserveCall();
    if (!q2.allowed) return json({ status: "quota_paused", calls: q2.calls, pause_at: PAUSE_AT }, 503);
    const pricing = await cardsight(`/v1/pricing/${match.id}`, params);
    const records = pricing?.raw?.records || [];
    const pool = isDefault
      ? baseRawPool(records)
      : records.filter((r: any) => norm(r.parallel_name) === vname && !isBadTitle(r.title));
    if (!isDefault && !pool.length) return complete("no_source",
      [{ source: "cardsight", outcome: `variant_not_priced:${vname}`, cardsight_card_id: match.id }]);

    // Raw: auction sales first; fixed asks only as labelled fallback.
    let rows: any[] = [];
    for (const [listingType, saleType] of [["auction", "auction"], ["fixed", "fixed_price"]]) {
      rows = toObservations(pool, { listingType, saleType, cardId: job.card_id,
        variantId: job.variant_id, matchId: match.id })
        .map((r: any) => ({ ...r, grade_company: null, grade: null,
          source_record_id: r.source_record_id.replace(`cardsight:${match.id}:`, `cardsight:${match.id}:raw:`) }));
      if (rows.length) break;
    }
    // Graded: pricing.graded[] -> companies -> grades -> records. Cache
    // each exact company+grade separately (Raw + PSA 1..10 ladder and
    // other companies), auction first per grade, fixed asks only when
    // that exact grade has no auction sales. Adjacent grades never mix.
    const gradedRows: any[] = [];
    for (const company of pricing?.graded || []) {
      const companyName = String(company?.company_name || "").trim().toUpperCase();
      if (!companyName) continue;
      for (const gradeGroup of company?.grades || []) {
        const gradeValue = String(gradeGroup?.grade_value ?? "").trim();
        if (!gradeValue) continue;
        const records = (gradeGroup?.records || []).filter((r: any) => {
          if (!(Number(r.price) > 0) || Number(r.price) > 1000000 || !r.date || Number.isNaN(Date.parse(r.date)) || BAD_GRADED_TITLE.test(r.title || "")) return false;
          if (isDefault) return !r.parallel_id && !looksParallel(r.title);
          return norm(r.parallel_name) === vname;
        });
        for (const [listingType, saleType] of [["auction", "auction"], ["fixed", "fixed_price"]]) {
          const picked = records
            .filter((r: any) => r.listing_type === listingType)
            .slice(0, 8);
          for (const r of picked) {
            gradedRows.push({
              card_id: job.card_id, variant_id: job.variant_id, source: "cardsight",
              sale_price: Number(r.price), currency: "USD",
              observed_at: new Date(r.date).toISOString(),
              source_record_id: `cardsight:${match.id}:${companyName}:${gradeValue}:${listingType}:${r.url || r.date}`,
              source_url: r.url || null, sale_type: saleType, condition: "graded",
              grade_company: companyName, grade: gradeValue,
              is_verified: false,
            });
          }
          if (picked.length) break;
        }
      }
    }
    rows = [...rows, ...gradedRows];
    if (!rows.length) return complete("no_source",
      [{ source: "cardsight", outcome: "no_price_at_source", cardsight_card_id: match.id }]);

    // Dedupe against already-cached CardSight records for this card/variant.
    const existing = await rest(
      `/price_observations?card_id=eq.${job.card_id}&source=eq.cardsight&select=source_record_id,variant_id&limit=1000`);
    const seen = new Set((existing.data || [])
      .filter((r: any) => (r.variant_id || null) === (job.variant_id || null))
      .map((r: any) => r.source_record_id));
    const fresh = rows.filter((r) => !seen.has(r.source_record_id));
    if (fresh.length) {
      const ins = await rest("/price_observations", { method: "POST", body: JSON.stringify(fresh) });
      if (ins.status >= 300) throw new Error(`insert_failed_${ins.status}`);
    }
    return complete("done",
      [{ source: "cardsight", outcome: "ok", cardsight_card_id: match.id, calls: 2 }],
      fresh.length);
  } catch (e) {
    return complete("failed",
      [{ source: "cardsight", outcome: `fetch_error:${(e as Error).message}` }],
      0, "cardsight lookup failed");
  }
});
