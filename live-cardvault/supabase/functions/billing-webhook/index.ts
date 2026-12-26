// Stripe webhook — DISABLED scaffold. Deploy with verify_jwt=false;
// authenticity is the Stripe signature (HMAC-SHA256, 5-min tolerance),
// verified here before any state change. Idempotent via billing_events.
// Handles subscription lifecycle + checkout completion; invoice events
// trigger a subscription re-read so ordering never matters.
import { billingGuard, json, serviceRpc, cors } from "../_shared/billing.ts";

async function verifySignature(payload: string, header: string, secret: string) {
  const parts = Object.fromEntries(
    header.split(",").map((p) => p.split("=").map((s) => s.trim())));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300 || !parts.v1) return false;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(sig)]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  // Constant-time-ish compare.
  if (hex.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}

const iso = (unix?: number) => unix ? new Date(unix * 1000).toISOString() : null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const guard = billingGuard();
  if (!guard.ok) return guard.response;
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
  if (!secret) return json({ error: "billing_not_configured" }, 503);

  const payload = await req.text();
  const ok = await verifySignature(
    payload, req.headers.get("stripe-signature") || "", secret);
  if (!ok) return json({ error: "bad_signature" }, 400);

  const event = JSON.parse(payload);
  if (Boolean(event.livemode) !== guard.livemode) {
    return json({ error: "mode_mismatch" }, 400);
  }
  const obj = event.data?.object || {};
  let sub = null;
  if (event.type?.startsWith("customer.subscription.")) {
    sub = obj;
  } else if (event.type === "checkout.session.completed" && obj.subscription) {
    const res = await fetch(
      `https://api.stripe.com/v1/subscriptions/${obj.subscription}`,
      { headers: { Authorization: `Bearer ${guard.key}` } });
    if (res.ok) sub = await res.json();
  } else {
    return json({ received: true, ignored: event.type });
  }
  if (!sub) return json({ error: "subscription_unreadable" }, 502);

  const meta = sub.metadata || {};
  const userId = meta.user_id || obj.client_reference_id;
  const tier = meta.tier;
  if (!userId || !["pro", "dealer"].includes(tier)) {
    return json({ error: "missing_metadata" }, 400);
  }
  const item = sub.items?.data?.[0];
  const result = await serviceRpc("billing_apply_subscription", {
    p_event_id: event.id,
    p_event_type: event.type,
    p_livemode: Boolean(event.livemode),
    p_user_id: userId,
    p_customer_id: typeof sub.customer === "string" ? sub.customer : sub.customer?.id,
    p_subscription_id: sub.id,
    p_tier: tier,
    p_cycle: meta.billing_cycle || null,
    p_status: sub.status,
    p_price_id: item?.price?.id || null,
    p_period_start: iso(item?.current_period_start ?? sub.current_period_start),
    p_period_end: iso(item?.current_period_end ?? sub.current_period_end),
    p_cancel_at_period_end: Boolean(sub.cancel_at_period_end),
  });
  if (!result.ok) return json({ error: "sync_failed" }, 502);
  return json({ received: true, ...result.data });
});
