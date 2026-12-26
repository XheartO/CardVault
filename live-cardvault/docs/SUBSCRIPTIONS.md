# IridesMint Subscriptions — implementation + launch gates

Status Dec 25, 2026: **scaffold built, billing DISABLED.** No Stripe
account is connected (connector checked: `not_connected`), no checkout,
no charges, beta free. Preview UI only; production promotion is Travis's
word only.

## Draft pricing (Travis approval pending)

| Plan | Monthly | Yearly | Notes |
| --- | --- | --- | --- |
| Free | $0 | $0 | Scanning/ID, scan-only collection, raw estimates, marketplace beta |
| Pro | $7.99 | $79.99 | Grade ladder, history/alerts, bulk, analytics, CSV (planned items labelled) |
| Dealer | $19.99 | $199.99 | Seller tools/dashboard; lower fees only when fees launch |

Undercuts CollX Pro/Gold web pricing found Dec 23. Yearly ≈17% saving.
Do not advertise unbuilt perks as included — plans screen labels them
"(planned)" and tests enforce it.

## Architecture (built)

- `premium_entitlements` (0038): highest active tier wins. `founder_comp`
  = permanent, free, Travis-granted. `paid` = mirrored from Stripe.
- Migration `0039_billing_scaffold.sql` (additive, shared DB):
  `billing_config` kill-switch (`enabled=false`, `mode=disabled`),
  `billing_customers`, `billing_subscriptions` (provider mirror),
  `billing_events` (webhook idempotency). All RLS-on, client grants
  revoked. `get_my_billing()` = member read of own state.
  `billing_apply_subscription(...)` = service-role-only webhook sync;
  trialing/active/past_due-within-period grants paid access, anything
  else expires it. Comps are never touched by paid sync.
- Edge functions (repo, **not deployed** — deploy is a launch step):
  `billing-checkout` (Stripe Checkout, subscription mode),
  `billing-portal` (Customer Portal: cancel/card/invoices),
  `billing-webhook` (signature-verified, mode-checked, idempotent;
  deploy with `verify_jwt=false`). All fail closed 503 unless
  `BILLING_ENABLED=true` + `BILLING_MODE=test|live` + matching
  `sk_test_`/`sk_live_` secret. Price IDs via secrets
  `STRIPE_PRICE_{PRO,DEALER}_{MONTHLY,YEARLY}`; also
  `STRIPE_WEBHOOK_SECRET`, `APP_URL`.
- Client: plans screen reads `get_my_billing()`; while disabled the only
  CTA is the server waitlist (0033). Checkout/manage buttons render only
  when the server says billing is enabled. Access is granted by webhook,
  never by the success redirect. Cancel = portal, access through period
  end; restore = re-subscribe via Checkout (comp users never paywalled).

## Provider research (Dec 25, 2026)

Stripe Billing + hosted Checkout + Customer Portal is the standard path:
webhooks are source of truth, portal handles cancel/card/plan changes.
US pricing found: processing 2.9% + 30¢, Billing 0.7% of volume
pay-as-you-go, Stripe Tax ~0.5% where registered, disputes $15.
On $7.99 Pro ≈ $0.59 fees → ≈$7.40 net before tax/refunds.
Alternatives if counsel prefers merchant-of-record (tax handled for you):
Paddle / Lemon Squeezy / Stripe Managed Payments — higher % cut, less
tax/compliance burden. Decision is Travis + counsel, not made here.

## Launch checklist — ALL gates before live mode

Travis decisions:
- [ ] Approve final prices/features/Dealer timing; free-tier limits.
- [ ] Connect Stripe via secure flow (never keys in chat); complete
      identity/bank/tax onboarding in Stripe; create Products/Prices;
      configure Customer Portal (cancel at period end, plan switch,
      invoice history); test mode end-to-end with test cards first
      (subscribe, renew, past_due, cancel, restore, refund, dispute).
- [ ] Domain live (iridesmint.com) + support@ mailbox for receipts,
      billing questions, cancellation help.
- [ ] Refund policy, trial policy (none assumed), price-change notice,
      dunning/grace period, account-deletion vs active subscription.

Counsel / compliance (NO-GO for charging until cleared):
- [ ] Image/catalog licensing for paid product; marketplace money
      transmission / escrow / INFORM Act / 1099-K if fees launch.
- [ ] Terms/privacy/subscription terms: auto-renew disclosure, cancel
      path as easy as signup (FTC click-to-cancel / state ARLs, CA etc.),
      renewal reminders where required, consent record.
- [ ] Sales tax: SaaS taxability by state, nexus thresholds, Stripe Tax
      registration decision; business entity/EIN/bank separation.
- [ ] COPPA/age gate, accessibility, chargeback/dispute playbook.

App stores (re-check at launch; rules moving):
- [ ] Digital subscription unlocked in native app = Apple IAP (3.1.1) /
      Google Play Billing by default. US storefront link-out to web
      checkout currently allowed (Apple no fee pending litigation;
      Google enrolled programs charge ~10% on subscriptions) — verify
      current terms before relying on either.
- [ ] Safest cross-platform: web = Stripe; native = store IAP; one
      entitlement record (`premium_entitlements`) fed by both webhook
      types. Physical-card marketplace payments stay off IAP.
- [ ] Store subscription metadata, review notes, restore-purchases
      button, manage-subscription deep links, Small Business Program
      enrollment (15% vs 30%) if eligible.

Ops before flipping `billing_config.enabled`:
- [ ] Deploy edge functions + webhook endpoint; set secrets (test first).
- [ ] Reconcile job: nightly Stripe-vs-DB subscription diff; alert on
      webhook failures; support runbook for comp/refund/restore.
- [ ] Feature-gate paid perks server-side (not just UI) as each ships.
- [ ] Promote Preview → production on Travis's explicit word only.

## Rollback

`migrations/0039_billing_scaffold_rollback.sql` drops billing tables/RPCs
and expires paid entitlements; comps/waitlist unaffected. Kill-switch:
set `billing_config.enabled=false` + `BILLING_ENABLED=false` stops new
checkouts immediately (existing Stripe subs still need portal/cancel).
