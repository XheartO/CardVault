import { EMPTY_STATES } from '../../emptyStates.js'

/** First-minute guide for a member with no cards yet. */
export default function HomeStarter({ onScan, onExplore }) {
  const steps = [
    ['Scan', 'Point your camera at any card, front or back.'],
    ['Confirm', 'Check the match, set the grade, add it to your Collection.'],
    ['Watch', 'Its value follows recorded sales — no guesses, “Price pending” until there is data.'],
  ]
  return (
    <section className="home-starter" aria-label="Get started">
      <h2>Start here</h2>
      <p className="muted">{EMPTY_STATES.emptyCollection}</p>
      <ol>
        {steps.map(([title, text], i) => (
          <li key={title}><span className="home-starter-n" aria-hidden="true">{i + 1}</span><span><b>{title}</b><br />{text}</span></li>
        ))}
      </ol>
      <button type="button" className="btn-primary" onClick={onScan}>Scan your first card</button>
      <button type="button" className="btn-ghost" onClick={onExplore}>Or browse the catalog</button>
    </section>
  )
}
