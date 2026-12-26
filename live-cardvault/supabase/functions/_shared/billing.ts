// Shared billing guard — DISABLED scaffold (Dec 25, 2026).
// Every billing edge function fails closed (503) unless ALL of:
//   BILLING_ENABLED=true, BILLING_MODE=test|live, STRIPE_SECRET_KEY set
//   and its prefix matches the mode (sk_test_ / sk_live_).
// Secrets are Edge Function secrets only — never client, never repo.
export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, stripe-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status, headers: { ...cors, "Content-Type": "application/json" },
  });

export function billingGuard(): { ok: true; key: string; livemode: boolean }
  | { ok: false; response: Response } {
  const enabled = Deno.env.get("BILLING_ENABLED") === "true";
  const mode = Deno.env.get("BILLING_MODE") || "disabled";
  const key = Deno.env.get("STRIPE_SECRET_KEY") || "";
  const prefixOk = (mode === "test" && key.startsWith("sk_test_")) ||
    (mode === "live" && key.startsWith("sk_live_"));
  if (!enabled || !prefixOk) {
    return { ok: false, response: json({ error: "billing_disabled" }, 503) };
  }
  return { ok: true, key, livemode: mode === "live" };
}

export async function stripeForm(
  key: string, path: string, params: Record<string, string>,
) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}

export async function requireUser(req: Request) {
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, Authorization: auth },
  });
  if (!res.ok) return null;
  const user = await res.json().catch(() => null);
  if (!user?.id || user.is_anonymous) return null;
  return user as { id: string; email?: string };
}

export async function serviceRpc(fn: string, body: Record<string, unknown>) {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: key, Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, data };
}
