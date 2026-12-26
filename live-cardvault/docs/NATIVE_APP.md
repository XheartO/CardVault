# IridesMint native app (Capacitor)

IridesMint ships as one Vite/React codebase wrapped with Capacitor for
iOS and Android. The web build remains the source of truth; native
projects in `android/` and `ios/` are shells around the built `dist/`.

- **App ID / bundle ID:** `com.iridesmint.app`
- **App name:** IridesMint
- **Web dir:** `dist`
- **Config:** `capacitor.config.json`
- **Checked-in artwork:** `resources/iridesmint-icon-source.jpg`. The
  generator creates `resources/icon.png` (1024×1024),
  `resources/splash.png` (2732×2732), Android density/adaptive assets,
  and the iOS app icon/splash variants. Generated PNGs are intentionally
  recreated after clone rather than stored as binary build artifacts.
  Install Pillow once with `python3 -m pip install pillow`, then run
  `npm run cap:assets` (or `python3 scripts/generate-native-assets.py`).
  `cap:sync` and `cap:copy` run the generator automatically. The
  `gradle-wrapper.jar` is likewise binary; let Android Studio or
  `gradle wrapper` recreate it.

## Everyday workflow

```bash
npm install
npm test
npm run cap:sync        # vite build + cap sync (both platforms)
npm run cap:android     # sync, then open Android Studio
npm run cap:ios         # sync, then open Xcode (Mac only)
npm run cap:doctor
```

Environment: the web bundle reads `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY` at build time (see `vite.config.js`). A native
build must be made with those set, exactly like a Vercel build — a
bundle built without them shows 0 cards. Never commit real values;
use a local `.env` (git-ignored) or CI secrets.

## Permissions already declared

- **Android** (`AndroidManifest.xml`): `INTERNET`, `CAMERA`
  (live scan via `getUserMedia`, incl. torch), camera hardware marked
  not-required. Photo picks use the system picker/file input, so no
  broad media-storage permission is requested.
- **iOS** (`Info.plist`): `NSCameraUsageDescription` and
  `NSPhotoLibraryUsageDescription` with user-facing reasons.
- **Deep link:** `com.iridesmint.app://auth` is registered on both
  platforms. Native Google/email auth redirects there; the app listens
  for `appUrlOpen` (and the launch URL), closes the system browser,
  parses/exchanges the Supabase callback, and adopts the session under
  the same anti-account-swap rules as web.

## Known blockers before a store beta

1. **Supabase redirect allowlist (dashboard, required for native auth).**
   Native auth code is wired (`@capacitor/app` + `@capacitor/browser`,
   system-browser OAuth, `appUrlOpen` handling), but Supabase will only
   redirect to allowlisted URLs. In the Supabase dashboard for project
   `syhzclgjpckzkdousuel`: **Authentication → URL Configuration →
   Redirect URLs → Add URL**, enter exactly:

   ```text
   com.iridesmint.app://auth
   ```

   Save, then test Google link/sign-in and email magic-link/secure flows
   on a real device. Keep the existing web Preview/Production redirect
   URLs in the same list; do not replace them. Guest start and scanning
   do not depend on this.
2. **Apple Developer account** ($99/yr) — required for signing,
   TestFlight, and the App Store. Not created yet; Travis's call.
3. **Google Play developer account** ($25 one-time) — required for Play
   internal testing. Not created yet; Travis's call.
4. **Mac + Xcode** for iOS builds/archives. This Linux VM cannot build
   iOS. Android builds need JDK + Android SDK (Android Studio); neither
   is installed on this VM, so no local APK/AAB was produced during
   prep — use Android Studio or CI.
5. **Signing material** must never be committed (`.gitignore` covers
   keystores/provisioning profiles). Android upload keystore and Apple
   certificates live in the store consoles / a password manager.

## Android: internal testing checklist

- [ ] Install Android Studio (JDK + SDK), open `android/`, let Gradle sync.
- [ ] Confirm `applicationId com.iridesmint.app`, versionCode/versionName
      bumped per release (`android/app/build.gradle`).
- [ ] Build a signed **AAB** (Build → Generate Signed App Bundle) with an
      upload keystore stored outside the repo.
- [ ] Play Console: create app, complete store listing, content rating,
      target audience, data-safety form (below), privacy policy URL.
- [ ] Upload AAB to **Internal testing**, add tester emails, share opt-in link.
- [ ] Test on a real device: camera permission prompt, live scan, photo
      upload, guest start, pack rip haptics, back-button behavior.

## iOS: TestFlight checklist

- [ ] On a Mac: `npm run cap:ios`, open `ios/App/App.xcodeproj` in Xcode.
- [ ] Set signing team (Apple Developer account), bundle ID
      `com.iridesmint.app`, version/build numbers.
- [ ] App Store Connect: create app record, privacy policy URL, App
      Privacy labels (below), screenshots, description, age rating.
- [ ] Archive (Product → Archive) and upload to TestFlight.
- [ ] Add internal testers; external testing needs Beta App Review.
- [ ] Test on a real device: camera/photo prompts with the usage strings,
      live scan, guest start, safe-area layout, share sheet.

## Privacy / store declarations (draft — verify before submitting)

Data the app actually handles today:

- **Account:** optional email/Google sign-in via Supabase; guest mode works.
- **Photos:** card scans upload to Supabase Storage for identification;
  scan photos are purged after 90 days (migration 0017). Profile avatar
  uploads are user-chosen.
- **Collection/profile data:** saved cards, username, badges/XP, wishlist.
- **No ads, no third-party analytics SDKs, no sale of personal data.**
- **Marketplace/payments:** not live; no payment data collected in-app.
  Revisit declarations before enabling listings, shipping, or payments.
- **Season Zero packs:** no purchase, no cash value — state this in the
  listing to avoid loot-box misclassification; odds are disclosed in-app.

Still needed before submission:

- [ ] Public privacy policy URL (domain `iridesmint.com` purchase pending).
- [ ] Support URL/email.
- [ ] Store screenshots (phone sizes both platforms) and feature graphic.
- [ ] Trademark/USPTO clearance and image-licensing review for launch.
- [ ] Account-deletion path in-app (Apple/Google requirement) — not built yet.

## Release hygiene

- Bump versions in `package.json`, `android/app/build.gradle`
  (versionCode + versionName), and Xcode (MARKETING_VERSION /
  CURRENT_PROJECT_VERSION) together.
- `npm test` green and a real-device scan pass before every beta upload.
- Web production promotion stays manual and separate from native releases.
