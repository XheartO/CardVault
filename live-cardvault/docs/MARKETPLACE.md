# IridesMint Marketplace — invite beta (Dec 22, 2026)

Migration `0028_marketplace.sql`. Preview first; production promotion
only on Travis's word. The DB migration is additive and live so Preview
can use it; no listings/sales are seeded.

## Honest beta scope

- Invite-beta members only (claimed username + secured + admitted).
- **IridesMint does not process payment, hold funds, or charge fees
  yet** (image-licensing counsel gate: NO-GO paid/fees until counsel).
  Buy/reserve opens a deal; buyer and seller arrange payment between
  themselves in Messages; seller confirms receipt; seller ships with
  tracking; buyer confirms delivery; then both can rate (buyer/seller
  5-star, completed deals only, migration 0024).
- No fake listings, sales, ratings, or balances. Empty states say so.

## Listings

- Sources: collection item (exact card/variant/grade/cert/condition
  derived server-side), identified scan, or manual catalog lookup.
- Exact variant/finish picker; raw needs condition, graded needs
  company + grade (+ optional cert). Price, shipping price/method,
  accepts-offers, description.
- 1–8 seller photos of the exact card required, uploaded to the
  `listing-photos` bucket under the seller's own folder.
- Duplicate prevention: one live listing per collection item; one live
  listing per slab cert; 20 listings/day/seller; edit price/shipping/
  description or end while active (not while reserved).

## Offers and deals

- Make / accept / decline / counter / accept-counter / withdraw;
  one open offer per buyer+listing; 72-hour expiry; 30 offers/day.
- Accepting (or Buy/reserve) reserves the listing, declines other open
  offers, and opens exactly one transaction.
- Lifecycle: `pending` (awaiting payment) → `paid` (seller confirmed
  receipt off-platform) → `shipped` (carrier + tracking required) →
  `completed` (buyer confirmed; listing sold; one copy transfers in
  collections with exact variant/grade/condition) → ratings.
- Unpaid deals can be cancelled (listing goes live again). Paid/shipped
  deals can be disputed with a reason; dispute resolution/support
  tooling is still to build — disputed deals freeze in that state.

## Trust and safety

- All writes via SECURITY DEFINER RPCs; direct table writes revoked;
  anon has no marketplace access; reads RLS-scoped to members and
  participants. Helper functions are not client-executable.
- Blocks hide listings and prevent offers/deals/messages; listing
  reports are stored (`marketplace_reports`, one open per reporter).
- In-app notifications (`marketplace_notifications`) for offers,
  counters, deals, payment, shipping, completion, disputes; Alerts tab
  with unread count and mark-all-read. Push notifications not wired.
- Follows + messaging integrate from listing detail and public profile.

## Still to build before paid launch

- Real checkout/escrow, fees, tax, shipping labels/addresses, dispute
  resolution + admin moderation queue, seller payouts, price alerts,
  auctions, trade offers, seller XP wiring to completed deals.
- Counsel review for payments/fees/image licensing before any of that.
