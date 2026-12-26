// Stripe Customer Portal (cancel / card update / invoices / restore
// access management) — DISABLED scaffold, fails closed like checkout.
// Portal configuration (cancel at period end, plan switching) is set in
// the Stripe Dashboard when Travis connects Stripe; see docs.
import { billingGuard, json, requireUser, serviceRpc, stripeForm, cors }
  from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const guard = billingGuard();
  if (!guard.ok) return guard.response;
  const user = await requireUser(req);
  if (!user) return json({ error: "sign_in_required" }, 401);

  // Customer id is server-side state; read it via service role REST.
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(
    `${url}/rest/v1/billing_customers?user_id=eq.${user.id}&select=provider_customer_id`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const rows = await res.json().catch(() => []);
  const customer = rows?.[0]?.provider_customer_id;
  if (!customer) return json({ error: "no_billing_customer" }, 404);

  const appUrl = Deno.env.get("APP_URL") || "";
  const session = await stripeForm(guard.key, "/billing_portal/sessions", {
    customer,
    ...(appUrl ? { return_url: `${appUrl}/?billing=portal-return` } : {}),
  });
  if (!session.ok || !session.data?.url) return json({ error: "portal_failed" }, 502);
  return json({ url: session.data.url });
});
