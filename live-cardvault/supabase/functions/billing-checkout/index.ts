// Stripe Checkout session (subscription mode) — DISABLED scaffold.
// Fails closed 503 until billingGuard() passes (see _shared/billing.ts).
// Access is granted ONLY by the verified webhook, never this redirect.
import { billingGuard, json, requireUser, stripeForm, cors } from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const guard = billingGuard();
  if (!guard.ok) return guard.response;
  const user = await requireUser(req);
  if (!user) return json({ error: "sign_in_required" }, 401);

  const { plan, cycle } = await req.json().catch(() => ({}));
  if (!["pro", "dealer"].includes(plan) || !["monthly", "yearly"].includes(cycle)) {
    return json({ error: "unknown_plan" }, 400);
  }
  const price = Deno.env.get(
    `STRIPE_PRICE_${String(plan).toUpperCase()}_${String(cycle).toUpperCase()}`);
  const appUrl = Deno.env.get("APP_URL") || "";
  if (!price || !appUrl) return json({ error: "billing_not_configured" }, 503);

  const session = await stripeForm(guard.key, "/checkout/sessions", {
    mode: "subscription",
    "line_items[0][price]": price,
    "line_items[0][quantity]": "1",
    client_reference_id: user.id,
    ...(user.email ? { customer_email: user.email } : {}),
    "subscription_data[metadata][user_id]": user.id,
    "subscription_data[metadata][tier]": plan,
    "subscription_data[metadata][billing_cycle]": cycle,
    "metadata[user_id]": user.id,
    "metadata[tier]": plan,
    "metadata[billing_cycle]": cycle,
    // Stripe Tax: enable only after tax registration decision (docs).
    // "automatic_tax[enabled]": "true",
    success_url: `${appUrl}/?billing=success`,
    cancel_url: `${appUrl}/?billing=cancelled`,
  });
  if (!session.ok || !session.data?.url) {
    return json({ error: "checkout_failed" }, 502);
  }
  return json({ url: session.data.url });
});
