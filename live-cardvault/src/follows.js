// Follow state normalization (migration 0025). Counts are real DB
// counts only — never invented; missing data reads as zero/empty.

export function normalizeFollowState(raw) {
  const n = (v) => {
    const x = Number(v)
    return Number.isFinite(x) && x > 0 ? Math.floor(x) : 0
  }
  return {
    followersCount: n(raw?.followers_count),
    followingCount: n(raw?.following_count),
    isFollowing: raw?.is_following === true,
    followsYou: raw?.follows_you === true,
    isSelf: raw?.is_self === true,
  }
}

export function followButtonLabel(state, busy = false) {
  if (busy) return 'Saving…'
  return state?.isFollowing ? 'Following' : 'Follow'
}

export function emptyFollowListText(kind, isSelf) {
  if (kind === 'followers') {
    return isSelf ? 'No followers yet.' : 'No followers yet.'
  }
  return isSelf
    ? 'You are not following anyone yet.'
    : 'Not following anyone yet.'
}
