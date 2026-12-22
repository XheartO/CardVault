import { useEffect, useState } from 'react'
import { getUserRatings } from './supabase'
import { normalizeRatings, starFills, ratingLabel } from './ratings.js'

function Stars({ average }) {
  return (
    <span className="rating-stars" aria-hidden="true">
      {starFills(average).map((fill, i) => (
        <span key={i} className={fill === 1 ? 'star full' : fill === 0.5 ? 'star half' : 'star'}>
          ★
        </span>
      ))}
    </span>
  )
}

function RatingRow({ role, rating }) {
  return (
    <div className="rating-row" role="img" aria-label={ratingLabel(role, rating)}>
      <span className="rating-role">{role === 'buyer' ? 'Buyer' : 'Seller'}</span>
      {rating.hasRatings ? (
        <>
          <Stars average={rating.average} />
          <b>{rating.average.toFixed(1)}</b>
          <span className="muted small">({rating.count})</span>
        </>
      ) : (
        <>
          <Stars average={null} />
          <span className="muted small">No ratings yet</span>
        </>
      )}
    </div>
  )
}

/** Separate Buyer and Seller 5-star ratings for an account.
 * Fetches aggregates via get_user_ratings; renders honest empty
 * states until completed marketplace deals are reviewed. */
export default function UserRatings({ userId, ratings: provided = null }) {
  const [ratings, setRatings] = useState(
    normalizeRatings(provided))
  useEffect(() => {
    if (provided || !userId) return undefined
    let live = true
    getUserRatings(userId)
      .then((r) => { if (live) setRatings(normalizeRatings(r)) })
      .catch(() => { if (live) setRatings(normalizeRatings(null)) })
    return () => { live = false }
  }, [userId, provided])
  return (
    <section className="user-ratings" aria-label="Buyer and seller ratings">
      <span className="ratings-title">Ratings</span>
      <RatingRow role="buyer" rating={ratings.buyer} />
      <RatingRow role="seller" rating={ratings.seller} />
    </section>
  )
}
