import { brandLeaf } from './brandLeaf'

export const LEGAL_ROUTES = {
  '/privacy': 'privacy',
  '/terms': 'terms',
  '/support': 'support',
  '/delete-account': 'delete-account',
  '/copyright': 'copyright',
}

export function legalRouteFromPath(pathname = '') {
  return LEGAL_ROUTES[pathname.replace(/\/+$/, '') || '/'] || null
}

const UPDATED = 'December 29, 2026'
const SUPPORT_EMAIL = 'support@iridesmint.com'

function Shell({ title, children }) {
  return (
    <main className="legal-page">
      <a className="legal-brand" href="/" aria-label="IridesMint home">
        <img src={brandLeaf} alt="" width="34" height="46" />
        <span><b>Irides</b><em>Mint</em></span>
      </a>
      <p className="legal-kicker">Season Zero beta · Catalog growing</p>
      <h1>{title}</h1>
      <p className="muted">Last updated {UPDATED}. IridesMint is in beta: the catalog, prices, and features are still growing, so some cards, backs, and prices may be missing or change.</p>
      {children}
      <nav className="legal-links" aria-label="Legal and support">
        <a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a>
        <a href="/delete-account">Delete account</a><a href="/copyright">Copyright</a>
      </nav>
    </main>
  )
}

export default function LegalPage({ page }) {
  if (page === 'privacy') return (
    <Shell title="Privacy Policy">
      <h2>What we collect</h2>
      <p>Account information (email or Google sign-in identifier, username, display name, avatar), your collection and wishlist, scan photos and scan results, messages, follows, ratings, device/browser information needed to run the service, and settings saved on your device.</p>
      <h2>How we use it</h2>
      <p>To sign you in, identify cards, show prices, save your collection, operate social and marketplace features, prevent abuse, debug the beta, and improve matching. Scan photos are private to your account and are not posted publicly. When you confirm or correct a scan result, that scan photo may be used to improve the scanner for everyone (as a reference example for that card); the photo itself is purged after 90 days — except photos of cards you save to your collection, which are kept private to your account for as long as the card stays in your collection — and a mathematical fingerprint of it may be retained for matching.</p>
      <h2>What other members can see</h2>
      <p>Your username, display name, avatar, badges, followers/following, buyer/seller ratings, and — unless you set it private — your collection. Purchase prices and private notes are never shown on public profiles.</p>
      <h2>Service providers</h2>
      <p>We use providers such as Supabase (database, authentication, storage), Vercel (hosting), Google (optional sign-in), and pricing/data sources such as CardSight and structured card databases. They process data only to provide their services to IridesMint.</p>
      <h2>Your choices</h2>
      <p>You can edit your profile, make your collection private, block/report users, and request account deletion. See <a href="/delete-account">Delete account</a>. We do not sell personal information.</p>
      <h2>Children</h2>
      <p>IridesMint is not directed to children under 13. If you believe a child provided personal information, contact us and we will delete it.</p>
      <h2>Contact</h2>
      <p>Privacy questions: <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.</p>
    </Shell>
  )
  if (page === 'terms') return (
    <Shell title="Terms of Use">
      <h2>Beta service</h2>
      <p>IridesMint Season Zero is a beta. The catalog is growing and incomplete; identification and price estimates can be wrong, stale, or missing. Prices are estimates from third-party and stored observations, not appraisals, offers, or guarantees of value.</p>
      <h2>Your account</h2>
      <p>Keep your sign-in secure and provide accurate information. You are responsible for activity under your account. One person may not impersonate another collector or create accounts to evade a ban, rating, or block.</p>
      <h2>Acceptable use</h2>
      <p>No fraud, counterfeit sales, harassment, spam, scraping, bulk image downloading, circumvention of security, or uploading content you do not have rights to share. Reviews must reflect real completed transactions; self-rating and review manipulation are prohibited.</p>
      <h2>Marketplace</h2>
      <p>Marketplace is an invite-only beta. IridesMint does not process payments, hold funds, or charge marketplace fees yet; buyer and seller arrange payment between themselves and assume that risk. List only cards you own, with your own photos of the exact card and honest condition. Sellers must ship with tracking after confirming payment; buyers confirm delivery before rating. Counterfeits, stolen goods, and misrepresented variants/grades are prohibited and may be removed. Season Zero pack creatures are virtual, earned in-app, and have no cash or real-world value.</p>
      <h2>Card names and images</h2>
      <p>Card names, artwork, team/league marks, and game properties belong to their respective owners. IridesMint is unofficial and is not endorsed by those owners. See <a href="/copyright">Copyright</a>.</p>
      <h2>Changes and termination</h2>
      <p>We may change, pause, or remove beta features. We may suspend accounts that violate these terms. Material changes will be posted here with a new date.</p>
      <h2>Contact</h2>
      <p><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
    </Shell>
  )
  if (page === 'support') return (
    <Shell title="Support">
      <p>Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> for account help, scan failures, wrong prices, safety reports, or beta feedback.</p>
      <h2>Fastest bug report</h2>
      <ul>
        <li>A screenshot</li>
        <li>The card you scanned (photo if it was a scan issue)</li>
        <li>What happened vs. what you expected</li>
        <li>Your username and device/browser</li>
      </ul>
      <p>Never send your password, API keys, or full payment-card details by email.</p>
      <h2>Known beta limits</h2>
      <p>Some categories are thin, some card backs and prices are missing, marketplace payment processing is not live, and push notifications are not wired yet. A missing price should say “Price pending,” never invent a number.</p>
    </Shell>
  )
  if (page === 'delete-account') return (
    <Shell title="Delete your account">
      <p>To delete your IridesMint account and associated personal data, email <a href={`mailto:${SUPPORT_EMAIL}?subject=Delete%20my%20IridesMint%20account`}>{SUPPORT_EMAIL}</a> from the email address on your account, or include your username if you signed in with Google.</p>
      <h2>What deletion removes</h2>
      <p>Your profile, username, collection, wishlist, follows, messages, ratings you gave, progression, Season Zero inventory, and scan photos, subject to limited retention required for security, fraud prevention, legal compliance, or completed-transaction records if marketplace transactions later exist.</p>
      <p>Deletion is permanent and cannot be undone. We will confirm the request before deleting to prevent someone else deleting your account.</p>
    </Shell>
  )
  return (
    <Shell title="Copyright & Takedown">
      <p>IridesMint is an unofficial collector tool. Trading-card names, artwork, logos, team/league marks, and game properties are owned by their respective rights holders and are shown for identification of physical cards. No endorsement is implied.</p>
      <h2>Report an issue</h2>
      <p>Rights holders may email <a href={`mailto:${SUPPORT_EMAIL}?subject=Copyright%20takedown%20request`}>{SUPPORT_EMAIL}</a> with: identification of the work, the exact IridesMint URL or card/category, your contact information, a good-faith statement, and a statement that the information is accurate and you are authorized to act.</p>
      <p>We review notices promptly, may remove or disable access to identified material, and may terminate repeat infringers. User scan photos are private by default and are not used as public catalog images without separate permission.</p>
      <h2>Attribution</h2>
      <p>Card data and pricing may come from structured community and commercial sources, including Scryfall, TCGdex, Lorcast, YGOPRODeck, CardSight, and PokéWallet (Data by PokéWallet — pokewallet.io). Source attribution does not imply endorsement by those services or by the underlying rights holders.</p>
      <h2>Game-specific notices</h2>
      <p>Magic: The Gathering — Unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.</p>
      <p>Disney Lorcana — this content uses trademarks and/or copyrights associated with Disney Lorcana TCG, used under Ravensburger’s Community Code. IridesMint is expressly prohibited from charging you to use or access this content. Not published or endorsed by Disney or Ravensburger.</p>
      <p>Flesh and Blood — © Legend Story Studios. Flesh and Blood™ is a trademark of Legend Story Studios. IridesMint is not affiliated with or endorsed by Legend Story Studios.</p>
      <p>All other card names, artwork, and marks belong to their respective owners. IridesMint is unofficial and not endorsed by them; images are shown for identification of physical cards.</p>
      <h2>Free identification</h2>
      <p>Card identification, catalog images, and prices are free forever. Any future paid plans charge only for services around cards (such as seller tools, alerts, and marketplace services), never for access to identification, images, or prices.</p>
    </Shell>
  )
}
