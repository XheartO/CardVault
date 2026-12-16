import { CONDITION_OPTIONS } from './supabase'

export const EMPTY_ITEM = { holder: '', variantId: '', gradeCompany: '', grade: '', cert: '', condition: '', purchasePrice: '', notes: '', quantity: 1 }

const COMPANIES = ['PSA', 'BGS', 'CGC', 'SGC']

export default function ItemForm({ form, setForm, variants = [] }) {
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value })
  // Keep a company already stored on the item even if it isn't in the list.
  const companies = form.gradeCompany && !COMPANIES.includes(form.gradeCompany) ? [...COMPANIES, form.gradeCompany] : COMPANIES
  return (
    <div className="save-form">
      <label>Quantity <input inputMode="numeric" value={form.quantity} onChange={set('quantity')} /></label>
      {variants.length > 0 && (
        <label>Card variant
          <select value={form.variantId || ''} onChange={set('variantId')}>
            <option value="">Unspecified</option>
            {variants.map((v) => {
              const label = [v.variant_name, v.parallel_color, v.finish, v.rarity, v.language, v.print_run ? `#/${v.print_run}` : null].filter(Boolean).join(' · ')
              return <option key={v.id} value={v.id}>{label || 'Unnamed variant'}</option>
            })}
          </select>
          <span className="muted small">Price history above is for the base card, not necessarily this variant.</span>
        </label>
      )}
      <label>Holder <input value={form.holder} placeholder="e.g. Top loader, Slab, Binder" onChange={set('holder')} /></label>
      <div className="form-row">
        <label>Grade company
          <select value={form.gradeCompany} onChange={set('gradeCompany')}>
            <option value="">Ungraded</option>
            {companies.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>Grade <input value={form.grade} placeholder="10" onChange={set('grade')} /></label>
      </div>
      <label>Certification # <input value={form.cert} onChange={set('cert')} /></label>
      <label>Condition
        <select value={form.condition} onChange={set('condition')}>
          <option value="">—</option>
          {CONDITION_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Purchase price ($) <input inputMode="decimal" value={form.purchasePrice} onChange={set('purchasePrice')} /></label>
      <label>Notes <input value={form.notes} onChange={set('notes')} /></label>
    </div>
  )
}
