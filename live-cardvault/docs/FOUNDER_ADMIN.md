# Founder Admin

Migration `0038_founder_admin.sql`. Preview UI first; production promotion
only on Travis's word. The database migration is additive and shared, so
entitlements/moderation/feature state are server-authoritative even before
the production client learns to display the admin panel.

## Access

Settings → **Founder Admin** appears only for `@starboytravi` and
`@xhearto` when the server profile has `is_founder = true`.

That UI check is not the security boundary. Every admin RPC calls
`founder_admin_actor()`, which requires all of:

- an authenticated session;
- username `starboytravi` or `xhearto`;
- `profiles.is_founder = true`;
- a non-anonymous, email-confirmed auth user.

Founder itself is not grantable or revocable in the panel. Migration 0035's
constraint still permits Founder only on Travis's two accounts.

## Powers

- Search claimed accounts.
- Grant/revoke OG and Beta badges.
- Grant/revoke beta admission.
- Grant permanent Pro/Dealer **Founder comps** or revoke a comp.
- Restrict/suspend/restore marketplace access.
- Change beta member limit and invite-only on/off.
- Review/close marketplace reports, optionally ending the listing.
- Feature/unfeature, end, or restore listings.
- Read the recent audit log.

Travis's two Founder accounts are protected from badge/admission/premium
revocation and from moderation. Both are seeded with permanent Dealer comp.

## Premium entitlement model

`premium_entitlements` is separate from `subscription_waitlist` and from any
future paid subscription:

- `source = 'founder_comp'`, `expires_at = null` means permanent comped
  access with no payment required.
- `source = 'paid'` is reserved for a future billing provider; no checkout
  or charge exists in this build.
- `get_my_entitlement()` returns the highest active tier for the signed-in
  account.
- Direct client reads/writes on the entitlement table are revoked; access
  is RPC-only.

## Safety and audit

- Every mutation requires a 3–500 character reason.
- Every mutation writes `admin_audit_log` with actor, action, target,
  before/after state, reason, and timestamp.
- Direct client writes to entitlement/audit tables are revoked.
- Profile guards preserve badges, beta admission, Founder, and moderation
  fields against ordinary client updates. Only Founder-admin RPCs set the
  transaction-local allowance after the server Founder check.
- Restricted/suspended accounts are blocked in
  `marketplace_require_member()`, so marketplace RPCs enforce moderation
  server-side.
- Featured listings expose `featured`/`featured_at` in listing JSON and
  support Marketplace sort `featured`.

## Rollback

`migrations/0038_founder_admin_rollback.sql` restores prior guard and
marketplace functions and drops the new tables/columns. Export
`premium_entitlements` and `admin_audit_log` first if comp/audit history
must be retained.
