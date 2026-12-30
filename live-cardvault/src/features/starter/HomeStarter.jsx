/** First-minute guide for a member with no cards yet. */
export default function HomeStarter({ onScan, onExplore }) {
  const steps = [
    ['Scan', 'Open the camera and frame one card. Front or back works.'],
    ['Review', 'Check the suggested match and its set details before saving.'],
    ['Collect', 'Add the confirmed card to your collection. Scan the next one whenever you are ready.'],
  ]
  return (
    <section className="home-starter" aria-label="Get started">
      <h2>Your first card starts here</h2>
      <ol>
        {steps.map(([title, text], i) => (
          <li key={title}><span className="home-starter-n" aria-hidden="true">{i + 1}</span><span><b>{title}</b><br />{text}</span></li>
        ))}
      </ol>
      <p className="muted small">Card identification, card images and available market prices are free. You only add a card after reviewing its match.</p>
      <button type="button" className="btn-primary" onClick={onScan}>Scan your first card</button>
      <button type="button" className="btn-ghost" onClick={onExplore}>Or browse the catalog first</button>
    </section>
  )
}
