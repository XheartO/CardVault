import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const app = read('../src/App.jsx')
const explore = read('../src/ExploreView.jsx')
const scan = read('../src/ScanView.jsx')
const detail = read('../src/CardDetail.jsx')
const styles = read('../src/styles.css')

test('main screens use one-pane-at-a-time segmented sections', () => {
  assert.match(app, /homePane/)
  assert.match(app, /\['for-you', 'For You'\], \['spotlight', 'Spotlight'\], \['more', 'More'\]/)
  assert.match(app, /collectionPane/)
  assert.match(app, /\['cards', 'Cards'\], \['packs', 'Packs'\], \['insights', 'Insights'\], \['engage', 'Engage'\]/)
  assert.match(app, /profilePane/)
  assert.match(app, /\['posts', 'Posts'\], \['collection', 'Collection'\], \['wishlist', 'Wishlist'\], \['about', 'About'\], \['photos', 'Photos'\]/)
  assert.match(explore, /\['discover', 'Discover'\], \['categories', 'Categories'\], \['grades', 'Grades'\], \['rookies', 'Rookies'\], \['collectors', 'Collectors'\]/)
  assert.match(detail, /\['overview', 'Overview'\], \['sales', 'Sales'\], \['details', 'Details'\]/)
})

test('sticky controls and settings bottom sheet are present', () => {
  assert.match(styles, /\.segmented-tabs\{position:sticky/)
  assert.match(styles, /\.home-search-top\{position:sticky/)
  assert.match(styles, /\.coll-toolbar\{top:58px\}/)
  assert.match(app, /settings-panel settings-sheet/)
  assert.match(styles, /\.settings-sheet\{position:fixed/)
  assert.doesNotMatch(app, /manual manual-lookup/)
  assert.match(scan, /manual-lookup-fallback/)
  assert.doesNotMatch(scan, /scan-advanced/)
  assert.match(app, /filter-sheet/)
})

test('scan interface is clean: single, bulk, upload, sticky result actions', () => {
  assert.match(scan, /scanMode/)
  assert.match(scan, /\['single', 'Single card'\], \['bulk', 'Bulk \/ binder'\]/)
  assert.match(scan, /Upload photo/)
  assert.match(scan, /scan-control-bar/)
  assert.match(scan, /scan-sticky-actions/)
  assert.match(scan, /Did you mean\?/)
  assert.match(scan, /scan-set-tools/)
  assert.match(scan, /top-matches-fold/)
  assert.doesNotMatch(scan, /> Flash</)
})

test('grading estimator has no user-facing entry point on card detail', () => {
  assert.doesNotMatch(detail, /GradingEstimator/)
  assert.doesNotMatch(detail, /GradedValueSlider/)
  assert.doesNotMatch(detail, /Grading estimator/)
  assert.doesNotMatch(detail, /worth graded/i)
})

test('compact layout keeps touch targets and reduced motion', () => {
  assert.match(styles, /\.segmented-tab\{[^}]*min-height:44px/)
  assert.match(styles, /\.settings-row\{min-height:56px/)
  assert.match(styles, /prefers-reduced-motion:reduce/)
})
