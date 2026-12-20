import test from 'node:test'
import assert from 'node:assert/strict'
import { parseAuthRedirect, stripAuthParams, friendlyAuthError, shouldAdoptAuthSession } from '../src/authRedirect.js'

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (sub) => `${b64({ alg: 'HS256' })}.${b64({ sub, is_anonymous: false })}.sig`
const UID = '0b6f6c1e-3d1c-4c55-9a3e-aaaaaaaaaaaa'

test('ordinary URLs are not auth redirects (incl. profile links)', () => {
  assert.equal(parseAuthRedirect('', '').present, false)
  assert.equal(parseAuthRedirect('#/u/travis', '').present, false)
  assert.equal(parseAuthRedirect('', '?ref=abc').present, false)
})

test('successful return: session read from the hash', () => {
  const hash = `#access_token=${jwt(UID)}&expires_in=3600&refresh_token=r1&token_type=bearer&type=magiclink`
  const r = parseAuthRedirect(hash, '')
  assert.equal(r.present, true)
  assert.equal(r.error, null)
  assert.equal(r.session.user_id, UID)
  assert.equal(r.session.refresh_token, 'r1')
  assert.equal(r.session.expires_in, 3600)
})

test('failed link: identity already linked elsewhere gets a plain message', () => {
  const r = parseAuthRedirect('#error=server_error&error_code=identity_already_exists&error_description=Identity+is+already+linked+to+another+user', '')
  assert.equal(r.session, null)
  assert.match(r.error, /already linked to another IridesMint account/)
})

test('error can arrive in the query string', () => {
  const r = parseAuthRedirect('', '?error=access_denied&error_description=User+denied')
  assert.equal(r.error, 'Sign-in was cancelled.')
})

test('a token that is not a JWT is rejected, not adopted', () => {
  const r = parseAuthRedirect('#access_token=garbage&refresh_token=r', '')
  assert.equal(r.session, null)
  assert.match(r.error, /unreadable/)
})

test('missing refresh token is rejected', () => {
  assert.equal(parseAuthRedirect(`#access_token=${jwt(UID)}`, '').session, null)
})

test('stripAuthParams removes only auth keys', () => {
  assert.equal(stripAuthParams('?error=x&error_description=y&keep=1'), '?keep=1')
  assert.equal(stripAuthParams('?error=x'), '')
  assert.equal(stripAuthParams(''), '')
})

test('friendlyAuthError falls back to the raw description', () => {
  assert.equal(friendlyAuthError('x', 'boom'), 'Sign-in failed: boom')
  assert.match(friendlyAuthError(undefined, undefined), /try again/)
})

test('returned session replaces a guest / empty device (email link in mail app)', () => {
  const guest = `${b64({ alg: 'HS256' })}.${b64({ sub: UID, is_anonymous: true })}.sig`
  assert.equal(shouldAdoptAuthSession({ pending: false, storedAccessToken: guest }), true)
  assert.equal(shouldAdoptAuthSession({ pending: false, storedAccessToken: null }), true)
  assert.equal(shouldAdoptAuthSession({ pending: false, storedAccessToken: undefined }), true)
})

test('returned session never silently replaces a secured account', () => {
  const secured = jwt(UID) // is_anonymous: false
  assert.equal(shouldAdoptAuthSession({ pending: false, storedAccessToken: secured }), false)
  assert.equal(shouldAdoptAuthSession({ pending: true, storedAccessToken: secured }), true)
  assert.equal(shouldAdoptAuthSession({ pending: false, storedAccessToken: 'not-a-jwt' }), false)
})

import { NATIVE_AUTH_REDIRECT, authRedirectUrl, isNativeAuthUrl, parseNativeAuthUrl } from '../src/authRedirect.js'

test('native auth redirect uses registered scheme, web preserves origin flow', () => {
  assert.equal(NATIVE_AUTH_REDIRECT, 'com.iridesmint.app://auth')
  assert.equal(authRedirectUrl({ isNative: true, origin: 'https://example.com', pathname: '/' }), 'com.iridesmint.app://auth')
  assert.equal(authRedirectUrl({ isNative: false, origin: 'https://1-black-five-76.vercel.app', pathname: '/' }), 'https://1-black-five-76.vercel.app/')
  assert.equal(authRedirectUrl({ isNative: false, origin: 'https://preview.example', pathname: '/app' }), 'https://preview.example/app')
})

test('native callback parses implicit session, error, code, and token_hash', () => {
  const ok = parseNativeAuthUrl(`com.iridesmint.app://auth#access_token=${jwt(UID)}&refresh_token=r2&expires_in=1800&type=magiclink`)
  assert.equal(ok.present, true)
  assert.equal(ok.session.user_id, UID)
  assert.equal(ok.session.refresh_token, 'r2')
  assert.equal(parseNativeAuthUrl('com.iridesmint.app://auth?error=access_denied').error, 'Sign-in was cancelled.')
  assert.equal(parseNativeAuthUrl('com.iridesmint.app://auth?code=abc123').code, 'abc123')
  const verify = parseNativeAuthUrl('com.iridesmint.app://auth?token_hash=hash123&type=email')
  assert.equal(verify.tokenHash, 'hash123')
  assert.equal(verify.verifyType, 'email')
})

test('non-auth deep links are ignored', () => {
  assert.equal(isNativeAuthUrl('com.iridesmint.app://auth#access_token=x'), true)
  assert.equal(isNativeAuthUrl('com.iridesmint.app://profile'), false)
  assert.equal(parseNativeAuthUrl('https://example.com/auth#access_token=x').present, false)
  assert.equal(parseNativeAuthUrl('not a url').present, false)
})
