import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeFollowState, followButtonLabel, emptyFollowListText } from '../src/follows.js'

test('missing follow data is honest zero, never invented', () => {
  const s = normalizeFollowState(null)
  assert.equal(s.followersCount, 0)
  assert.equal(s.followingCount, 0)
  assert.equal(s.isFollowing, false)
  assert.equal(followButtonLabel(s), 'Follow')
  assert.match(emptyFollowListText('followers', true), /No followers yet/)
  assert.match(emptyFollowListText('following', true), /not following anyone/)
})

test('real counts and following state pass through', () => {
  const s = normalizeFollowState({
    followers_count: 12, following_count: 3,
    is_following: true, follows_you: true, is_self: false,
  })
  assert.equal(s.followersCount, 12)
  assert.equal(s.followingCount, 3)
  assert.equal(followButtonLabel(s), 'Following')
})

test('migration blocks self-follow, duplicates, anon, and block evasion', () => {
  const sql = readFileSync(new URL(
    '../migrations/0025_user_follows.sql', import.meta.url), 'utf8')
  assert.match(sql, /primary key \(follower_id, followee_id\)/)
  assert.match(sql, /check \(follower_id <> followee_id\)/)
  assert.match(sql, /enable row level security/)
  assert.match(sql, /user_blocks/)
  assert.match(sql, /sever_follows_on_block/)
  assert.match(sql, /revoke all on function public\.follow_user\(uuid\) from public, anon/)
  assert.match(sql, /grant execute on function public\.follow_user\(uuid\) to authenticated/)
  assert.doesNotMatch(sql, /grant execute[^;]*to anon/)
})

test('profile UI exposes Follow, counts, lists, and Message', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8')
  const comp = readFileSync(new URL('../src/FollowSocial.jsx', import.meta.url), 'utf8')
  assert.match(app, /FollowSocial variant="fb" userId={profile.id}/)
  assert.match(app, /FollowSocial variant="fb" userId={myProfile.id} isOwn/)
  assert.match(comp, />Followers</)
  assert.match(comp, />Following</)
  assert.match(comp, />Message</)
})
