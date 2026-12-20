import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('capacitor config locks IridesMint identity', () => {
  const cfg = JSON.parse(read('capacitor.config.json'))
  assert.equal(cfg.appId, 'com.iridesmint.app')
  assert.equal(cfg.appName, 'IridesMint')
  assert.equal(cfg.webDir, 'dist')
  const pkg = JSON.parse(read('package.json'))
  assert.ok(pkg.dependencies['@capacitor/core'])
  assert.ok(pkg.dependencies['@capacitor/android'])
  assert.ok(pkg.dependencies['@capacitor/ios'])
  assert.ok(pkg.dependencies['@capacitor/app'])
  assert.ok(pkg.dependencies['@capacitor/browser'])
  assert.ok(pkg.devDependencies['@capacitor/cli'])
  assert.match(pkg.scripts['cap:sync'], /cap sync/)
})

test('native projects declare camera/photo access honestly', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml')
  assert.match(manifest, /android\.permission\.CAMERA/)
  assert.match(manifest, /com\.iridesmint\.app/)
  assert.doesNotMatch(manifest, /READ_EXTERNAL_STORAGE|READ_MEDIA_IMAGES/)
  const plist = read('ios/App/App/Info.plist')
  assert.match(plist, /NSCameraUsageDescription/)
  assert.match(plist, /NSPhotoLibraryUsageDescription/)
  assert.match(plist, /scan trading cards/)
})

test('leaf icon/splash assets exist at native sizes', () => {
  for (const p of [
    'resources/icon.png',
    'resources/splash.png',
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png',
    'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png',
    'ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png',
    'docs/NATIVE_APP.md',
  ]) assert.ok(existsSync(new URL(`../${p}`, import.meta.url)), p)
})
