import { useEffect, useState } from 'react'
import { joinSubscriptionWaitlist, getMySubscriptionWaitlist, getMyEntitlement, getMyBilling, startBillingCheckout, openBillingPortal } from './supabase.js'
import { SUBSCRIPTION_PLANS, COMPARISON_ROWS, planPrice, yearlySavingsPct } from './subscriptionPlans.js'
import { entitlementLabel, tierRank } from './founderAdmin.js'
import { billingCta, subscriptionSummary } from './billing.js'

function cell(v) {
  if (v === true) return <span aria-label="Included">✓</span>
  if (v === false) return <span className="sub-no" aria-label="Not included">—</span>
  return v
}

// Preview layout only: no payment exists. CTA records waitlist interest
// server-side (0033) against the signed-in member — never local-only.
export default function SubscriptionPlans() {
  const [cycle, setCycle] = useState('monthly')
  const [joined, setJoined] = useState('')
  const [entitlement, setEntitlement] = useState(null)
  const [billing, setBilling] = useState(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    getMySubscriptionWaitlist()
      .then((row) => { if (live && row?.plan) setJoined(row.plan) })
      .catch(() => { /* not joined / offline: CTA still offered */ })
    getMyEntitlement()
      .then((row) => { if (live && row?.tier) setEntitlement(row) })
      .catch(() => { /* entitlement infra unavailable: beta copy still honest */ })
    getMyBilling()
      .then((row) => { if (live && row) setBilling(row) })
      .catch(() => { /* billing scaffold unavailable: waitlist-only */ })
    return () => { live = false }
  }, [])
  const billingEnabled = billing?.billing_enabled === true
  const goBilling = async (fn, key) => {
    setBusy(key); setErr('')
    try {
      const { url } = await fn()
      if (url) window.location.assign(url)
    } catch {
      setErr('Billing is not available yet — no payment was taken.')
    } finally { setBusy('') }
  }
  const join = async (planId) => {
    setBusy(planId); setErr('')
    try {
      const row = await joinSubscriptionWaitlist(planId, cycle)
      setJoined(row?.plan || planId)
    } catch {
      setErr('Could not save your waitlist spot — check your connection and try again.')
    } finally { setBusy('') }
  }
  return (
    <div className="sub-plans">
      <p className="sub-beta-note"><b>Beta is free.</b> Paid plans are coming soon — draft prices below, no payment is taken here and nothing auto-charges. Beta members keep full access free during beta.</p>
      {entitlement && entitlement.tier !== 'free' && (
        <p className="ok" role="status">
          ✓ Your account has <b>{entitlementLabel(entitlement)}</b> access.
          {entitlement.source === 'founder_comp'
            ? ' No subscription or payment is required for this grant.'
            : ''}
        </p>
      )}
      <div className="seg-toggle sub-cycle" role="group" aria-label="Billing cycle">
        <button type="button" className={cycle === 'monthly' ? 'active' : ''} aria-pressed={cycle === 'monthly'} onClick={() => setCycle('monthly')}>Monthly</button>
        <button type="button" className={cycle === 'yearly' ? 'active' : ''} aria-pressed={cycle === 'yearly'} onClick={() => setCycle('yearly')}>Yearly · save ~17%</button>
      </div>
      <div className="sub-cards">
        {SUBSCRIPTION_PLANS.map((plan) => (
          <section key={plan.id} className={`sub-card${plan.popular ? ' sub-popular' : ''}`} aria-label={`${plan.name} plan`}>
            {plan.popular && <span className="sub-pop-badge">Most popular</span>}
            <h3>{plan.name}</h3>
            <p className="sub-tagline">{plan.tagline}</p>
            <p className="sub-price">
              <b>${planPrice(plan, cycle).toFixed(2)}</b>
              <span>{plan.monthly === 0 ? ' forever' : cycle === 'yearly' ? ' / year' : ' / month'}</span>
            </p>
            {plan.monthly > 0 && cycle === 'yearly' && (
              <p className="sub-save">Save {yearlySavingsPct(plan)}% vs monthly</p>
            )}
            <ul className="sub-features">
              {plan.features.map((f) => <li key={f}>{f}</li>)}
            </ul>
            {plan.id === 'free' ? (
              <p className="sub-current">Your plan during beta</p>
            ) : billingCta({ billingEnabled, entitlement, plan: plan.id, joinedPlan: joined }) === 'included' ? (
              <p className="sub-current">Included with your {entitlementLabel(entitlement)} access</p>
            ) : billingCta({ billingEnabled, entitlement, plan: plan.id, joinedPlan: joined }) === 'checkout' ? (
              <button type="button" className="btn-primary" disabled={!!busy}
                onClick={() => goBilling(() => startBillingCheckout(plan.id, cycle), plan.id)}>
                {busy === plan.id ? 'Opening…' : `Subscribe to ${plan.name}`}
              </button>
            ) : joined === plan.id ? (
              <p className="ok" role="status">✓ You're on the {plan.name} waitlist — we'll notify you at launch.</p>
            ) : (
              <button type="button" className="btn-primary" disabled={!!busy} onClick={() => join(plan.id)}>
                {busy === plan.id ? 'Saving…' : `Notify me — join ${plan.name} waitlist`}
              </button>
            )}
          </section>
        ))}
      </div>
      {billingEnabled && billing?.subscription && (
        <p className="sub-beta-note">
          {subscriptionSummary(billing.subscription)}{' '}
          <button type="button" disabled={!!busy}
            onClick={() => goBilling(openBillingPortal, 'portal')}>
            {busy === 'portal' ? 'Opening…' : 'Manage / cancel subscription'}
          </button>
        </p>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      <h3 className="sub-compare-head">Compare plans</h3>
      <div className="sub-table-wrap">
        <table className="sub-table">
          <thead><tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Pro</th><th scope="col">Dealer</th></tr></thead>
          <tbody>
            {COMPARISON_ROWS.map(([label, free, pro, dealer]) => (
              <tr key={label}><th scope="row">{label}</th><td>{cell(free)}</td><td>{cell(pro)}</td><td>{cell(dealer)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sub-faq">
        <h3>Questions</h3>
        <p><b>When do paid plans start?</b> After beta, once licensing and payment processing are ready. Prices shown are drafts and may change before launch.</p>
        <p><b>Do beta members pay?</b> No — beta access is free, and joining the waitlist never charges you.</p>
        <p><b>How will billing/cancel work?</b> At launch: monthly or yearly, auto-renewing until cancelled, cancel anytime in Settings and keep access through the paid period. Exact terms will be shown before any purchase.</p>
        <p><b>Are marketplace fees included?</b> No fees exist yet. Dealer's lower-fee benefit is planned for when fees launch.</p>
      </div>
    </div>
  )
}
