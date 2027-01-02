import { useEffect, useRef, useState } from 'react'
import {
  downscaleImage, uploadScanPhoto, createScanSession, pollScanSession,
  getCardById, identifyCard, getCardImage, getSignedImageUrl, getCardsByNumber, getPriceEstimateDataForCards, getPriceEstimateData,
} from './supabase'
import CardDetail from './CardDetail'
import Icon from './Icon'
import SetMatches, { SetPicker, useSets } from './SetSearch'
import { isIdentified, ocrNumber } from './scanRules'
import { didYouMeanCandidates, ocrReadHint, showDidYouMean } from './scanCandidates'
import { pickOcrCard, decideAnswer } from './ocrTieBreak'
import { recordScanFeedback } from './features/scanfeedback/feedback'
import { awardLocalXp } from './features/profile/leveling'
import BulkScan from './features/dec18/BulkScan.jsx'
import PriceEstimate from './PriceEstimate.jsx'
import ScanHistoryStrip from './features/scanhistory/ScanHistoryStrip.jsx'
import { addScanHistory } from './features/scanhistory/history.js'
import { createQueue, idbStore, processQueue, isNetworkError } from './features/offline/scanQueue.js'
import { analyzeFrameQuality } from './scanQuality.js'
import { registerBackHandler } from './navigation.js'
import { combineSideResults, SIDE_MODES } from './scanSides.js'
import { playIdentifySound, unlockIdentifySound, scanSoundEnabled, setScanSoundEnabled } from './identifySound.js'
import { summarizePriceEstimate, savedCardValue } from './priceEstimate.js'

// Scan tab: tapping Scan opens the LIVE rear camera immediately, with a 5:7
// card guide, capture button, and gallery upload in the bottom-left.
// Capture grabs the frame to canvas -> JPEG -> same upload/session/poll flow
// as a gallery pick. If the camera is blocked, show the error + upload + retry.

export default function ScanView({ onOpenCard, onSaved, userId = null, founderProfile = null }) {
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const fileRef = useRef(null)
  const [camError, setCamError] = useState('')
  const [phase, setPhase] = useState('camera') // camera | uploading | polling | result | failed
  const [status, setStatus] = useState('')
  const [session, setSession] = useState(null)
  const [topCards, setTopCards] = useState([]) // resolved card rows for top-3
  const [disagreeCard, setDisagreeCard] = useState(null)
  const [ocrCard, setOcrCard] = useState(null) // card named by the printed number + name
  const [picked, setPicked] = useState(null)
  const [flashOn, setFlashOn] = useState(false)
  const [scanMode, setScanMode] = useState('single') // single | bulk
  const [sideMode, setSideMode] = useState('front') // front | front-back
  const [sideStep, setSideStep] = useState('front') // which side to capture next
  const [frontResult, setFrontResult] = useState(null) // {session, topCards, ocrCard}
  const [combined, setCombined] = useState(null) // combineSideResults output
  const [pickedSessionId, setPickedSessionId] = useState(null)
  const [backPhotoUrl, setBackPhotoUrl] = useState(null)
  const [backSessionId, setBackSessionId] = useState(null)
  const [priceDataByCard, setPriceDataByCard] = useState({})
  const [historyTick, setHistoryTick] = useState(0)
  const [viewing, setViewing] = useState(null) // { card, scanSessionId, photoUrl } opened from history / offline results
  const [queued, setQueued] = useState(0)
  const [ready, setReady] = useState([]) // scans finished after reconnecting, awaiting the member's review
  const queueRef = useRef(null)
  const drainingRef = useRef(false)
  if (!queueRef.current) { try { queueRef.current = createQueue(idbStore()) } catch { queueRef.current = null } }
  const [savedToast, setSavedToast] = useState('')
  const [soundOn, setSoundOn] = useState(() => scanSoundEnabled())
  const soundPlayedRef = useRef(new Set())
  const [quality, setQuality] = useState(null)
  const [captured, setCaptured] = useState(false)
  const busyRef = useRef(false)
  const lastBlobRef = useRef(null)
  const startedRef = useRef(0)
  async function toggleFlash() {
    const track = streamRef.current?.getVideoTracks?.()[0]
    if (!track?.applyConstraints) { setStatus('Flash is not available on this camera.'); return }
    try { await track.applyConstraints({ advanced: [{ torch: !flashOn }] }); setFlashOn(!flashOn) }
    catch { setStatus('Flash is not available on this camera.') }
  }
  const feedbackSentRef = useRef(new Set())
  function logFeedback(action, cardId, rank) {
    if (!session?.id) return
    const key = `${session.id}:${action}:${cardId ?? ''}`
    if (feedbackSentRef.current.has(key)) return
    feedbackSentRef.current.add(key)
    recordScanFeedback({ sessionId: session.id, action, cardId, rank })
    // Streak dates for engagement hub
    try {
      const k = 'iridesmint_scan_dates'; const today = new Date().toISOString().slice(0, 10)
      const days = JSON.parse(localStorage.getItem(k) || '[]')
      if (!days.includes(today)) localStorage.setItem(k, JSON.stringify([...days, today]))
    } catch { /* local only */ }
  }
  const sets = useSets()
  const [setId, setSetId] = useState('') // kept between scans
  function rememberScan(c) {
    if (!c?.id) return
    addScanHistory(userId, {
      cardId: c.id, name: c.subject_name || c.name, number: c.card_number,
      setName: (sets || []).find?.((x) => x.id === c.set_id)?.name || '',
    })
    setHistoryTick((t) => t + 1)
  }
  function estimateFor(cardId) {
    const data = priceDataByCard[cardId]
    if (!data) return null
    try { return summarizePriceEstimate(data).headline?.estimate ?? null } catch { return null }
  }
  // Identify chime, once per session+card, tiered by estimated value.
  function playIdentifyOnce(card) {
    if (!card?.id) return
    const key = `${session?.id || 'pick'}:${card.id}`
    if (soundPlayedRef.current.has(key)) return
    soundPlayedRef.current.add(key)
    playIdentifySound(estimateFor(card.id))
  }
  function pickCard(c, sessionId = null) {
    rememberScan(c)
    playIdentifyOnce(c)
    setPickedSessionId(sessionId || combined?.sessionFor?.(c.id) || session?.id || null)
    setPicked(c)
  }
  // Saved a scanned card: brief confirmation, then straight back to the
  // camera ready for the next card (Front only and Front + Back alike).
  function handleScanSaved(card, saved = {}) {
    // Save chime (Travis Dec 29): accurate value is only known once
    // graded/grade is entered, so tier sounds off again on save —
    // exact graded price when graded, raw otherwise, pending = base.
    // Separate moment from identify; same toggle/tiers.
    const data = card?.id ? priceDataByCard[card.id] : null
    if (data) playIdentifySound(savedCardValue(data, saved))
    else if (card?.id) getPriceEstimateData(card.id)
      .then((rows) => playIdentifySound(savedCardValue(rows, saved)))
      .catch(() => playIdentifySound(null))
    const name = card?.subject_name || card?.name || 'Card'
    setSavedToast(`✓ Saved ${name} to your collection`)
    setTimeout(() => {
      setSavedToast('')
      setPicked(null); setViewing(null)
      setPhase('camera'); setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null)
      resetSides(); setStatus('')
      startCamera()
    }, 1100)
  }
  function resetSides() { setSideStep('front'); setFrontResult(null); setCombined(null); setPickedSessionId(null); setBackPhotoUrl(null); setBackSessionId(null) }
  async function openFromHistory(cardId) {
    const card = await getCardById(cardId).catch(() => null)
    if (card) setViewing({ card, scanSessionId: null, photoUrl: null })
  }
  function closeViewing() { setViewing(null); setTimeout(startCamera, 0) }

  // ---- Offline queue: photos taken without a signal scan when we're back ----
  async function refreshQueued() { try { setQueued(queueRef.current ? await queueRef.current.count() : 0) } catch { /* no IndexedDB */ } }
  async function scanQueuedItem(item) {
    const url = await uploadScanPhoto(item.blob)
    const sid = await createScanSession(url, item.setId || null)
    const row = await pollScanSession(sid, () => {})
    if (row.status === 'failed') throw new Error('Scan failed')
    const top = ((row.candidates || {}).top3 || [])[0]
    const card = top ? await getCardById(top.card_id) : null
    return { card, confident: isIdentified(row.candidates || {}), sessionId: sid, photoUrl: url }
  }
  async function drainQueue() {
    if (!queueRef.current || drainingRef.current || navigator.onLine === false) return
    drainingRef.current = true
    try {
      const store = idbStore()
      const out = await processQueue({
        store, scanFn: scanQueuedItem, isOnline: () => navigator.onLine !== false,
        onResult: (it, res) => setReady((r) => [...r, { id: it.id, ...res }]),
        onDropped: () => setStatus('A saved photo could not be scanned — please retake it.'),
      })
      if (out.done) setStatus(`${out.done} saved photo${out.done === 1 ? '' : 's'} scanned — review below.`)
    } catch { /* try again on the next online event */ }
    drainingRef.current = false
    refreshQueued()
  }
  useEffect(() => {
    refreshQueued(); drainQueue()
    window.addEventListener('online', drainQueue)
    return () => window.removeEventListener('online', drainQueue)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function enqueueOffline(blob) {
    try {
      await queueRef.current.add({ blob, setId: setId || null })
      await refreshQueued()
      setStatus("You're offline — photo saved. It will scan automatically when you're back online.")
    } catch (e) { setStatus(e.message || 'Could not save the photo offline.') }
    setPhase('camera')
  }

  // Scan result/detail screens join the shared back stack: Back from a
  // picked card returns to the result, Back from the result/failed
  // screen returns to the camera (without logging a rejection).
  useEffect(() => {
    if (picked) return registerBackHandler('scan-picked', () => setPicked(null), { priority: 95, label: 'Back', visible: false })
    if (phase === 'result' || phase === 'failed') {
      return registerBackHandler('scan-result', () => {
        setPhase('camera'); setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null); resetSides(); startCamera()
      }, { priority: 65, label: 'Back to camera' })
    }
    if (scanMode === 'bulk') return registerBackHandler('scan-bulk', () => setScanMode('single'), { priority: 30, label: 'Back to single scan' })
    return undefined
  }, [picked, phase, scanMode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Price estimates for every card the result screen might show:
  // identified answer, Did-you-mean candidates, pick-two, top matches.
  useEffect(() => {
    if (phase !== 'result') return undefined
    const ids = [...new Set([
      ...topCards.map((c) => c.id),
      disagreeCard?.id,
      ocrCard?.id,
    ].filter(Boolean))]
    if (!ids.length) return undefined
    let live = true
    getPriceEstimateDataForCards(ids)
      .then((byCard) => { if (live) setPriceDataByCard((prev) => ({ ...prev, ...byCard })) })
      .catch(() => {})
    return () => { live = false }
  }, [phase, topCards, disagreeCard, ocrCard])

  // Auto-identified result: chime once, tiered by value. Give price data a
  // brief chance to land so a $100+ card sparkles; price pending = base.
  useEffect(() => {
    if (phase !== 'result' || !session) return undefined
    const cands = session.candidates || {}
    const top1 = topCards[0]
    const visionOk = !!top1 && (isIdentified(cands) || combined?.agree === true) && (!setId || top1.set_id === setId)
    const { answer } = decideAnswer({
      ocrCard: combined && !combined.agree ? null : ocrCard, top1,
      autoAccept: combined ? combined.agree : cands.auto_accept === true,
      margin: cands.margin, visionOk: combined && !combined.agree ? false : visionOk,
    })
    if (!answer) return undefined
    const key = `${session.id}:${answer.id}`
    if (soundPlayedRef.current.has(key)) return undefined
    if (priceDataByCard[answer.id]) { playIdentifyOnce(answer); return undefined }
    const t = setTimeout(() => playIdentifyOnce(answer), 1400)
    return () => clearTimeout(t)
  }, [phase, session, topCards, ocrCard, combined, setId, priceDataByCard]) // eslint-disable-line react-hooks/exhaustive-deps

  const camGenRef = useRef(0)
  function attachStream() {
    const video = videoRef.current
    const stream = streamRef.current
    if (!video || !stream) return
    if (video.srcObject !== stream) video.srcObject = stream
    video.play?.().catch(() => {})
  }
  async function startCamera() {
    setCamError('')
    const gen = ++camGenRef.current
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })
      if (gen !== camGenRef.current) { stream.getTracks().forEach((t) => t.stop()); return }
      streamRef.current = stream
      // The <video> may not be mounted yet (returning from result/detail/
      // save screens calls startCamera in the same tick as setPhase), so
      // this attach can miss; the effect below re-attaches on mount.
      attachStream()
    } catch (e) {
      if (gen === camGenRef.current) {
        setCamError(`Camera unavailable: ${e.name === 'NotAllowedError' ? 'permission denied — allow camera access and retry, or upload a photo instead.' : e.message}`)
      }
    }
  }

  useEffect(() => {
    startCamera()
    return () => { camGenRef.current += 1; streamRef.current?.getTracks().forEach((t) => t.stop()) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Re-attach the live stream whenever the viewfinder (re)mounts: after
  // save-return, rescan, retry-after-error, and bulk -> single switches
  // the <video> is a fresh element with no srcObject.
  useEffect(() => {
    if (phase === 'camera' && scanMode === 'single' && !camError) attachStream()
  })

  // On-device frame guidance: sample only the guide area, twice a second.
  useEffect(() => {
    if (phase !== 'camera' || scanMode !== 'single' || camError) return undefined
    const canvas = document.createElement('canvas'); canvas.width = 72; canvas.height = 100
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const tick = () => {
      const v = videoRef.current
      if (!v?.videoWidth || !ctx) return
      const gw = v.videoWidth * 0.62, gh = gw * 1.4
      const gx = (v.videoWidth - gw) / 2, gy = Math.max(0, (v.videoHeight - gh) / 2)
      try {
        ctx.drawImage(v, gx, gy, gw, Math.min(gh, v.videoHeight), 0, 0, 72, 100)
        const img = ctx.getImageData(0, 0, 72, 100)
        setQuality(analyzeFrameQuality(img.data, 72, 100))
      } catch { /* guidance is advisory only */ }
    }
    tick()
    const t = setInterval(tick, 500)
    return () => clearInterval(t)
  }, [phase, scanMode, camError])

  function captureBlob() {
    const video = videoRef.current
    if (!video || !video.videoWidth) throw new Error('Camera is not ready yet')
    const max = 1600
    const scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(video.videoWidth * scale)
    canvas.height = Math.round(video.videoHeight * scale)
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not capture frame'))), 'image/jpeg', 0.9))
  }

  async function runScan(blob) {
    if (busyRef.current) return // accidental double-taps never submit twice
    busyRef.current = true
    lastBlobRef.current = blob
    startedRef.current = Date.now()
    setCaptured(true); setTimeout(() => setCaptured(false), 900)
    setStatus(''); setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null); setPicked(null); setPriceDataByCard({})
    if (navigator.onLine === false && sideMode === 'front-back') {
      setStatus('Front + Back needs a connection so both sides match together — reconnect, or switch to Front only to queue offline.')
      busyRef.current = false
      return
    }
    if (navigator.onLine === false && queueRef.current) { try { return await enqueueOffline(blob) } finally { busyRef.current = false } }
    setPhase('uploading')
    setStatus(sideMode === 'front-back' ? `${sideStep === 'front' ? 'Front' : 'Back'} captured ✓ Uploading…` : 'Photo captured ✓ Uploading…')
    try {
      const photoUrl = await uploadScanPhoto(blob)
      if (sideMode === 'front-back' && sideStep === 'front') {
        const front = await runSession(photoUrl, setId, { deferResult: true })
        if (front?.session?.status === 'failed') { setPhase('failed'); return }
        setFrontResult(front)
        setSideStep('back')
        setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null)
        setPhase('camera')
        setStatus('Front captured ✓ Now flip the card and capture the BACK.')
        startCamera()
        return
      }
      if (sideMode === 'front-back' && sideStep === 'back' && frontResult) {
        const back = await runSession(photoUrl, setId, { deferResult: true })
        if (back?.session?.status === 'failed') { setPhase('failed'); return }
        setBackPhotoUrl(back.session.photo_url || photoUrl)
        setBackSessionId(back.session.id)
        const both = combineSideResults(frontResult, back)
        setCombined(both)
        setSession(frontResult.session)
        setTopCards(both.cards.slice(0, 3))
        setOcrCard(frontResult.ocrCard || back.ocrCard || null)
        setDisagreeCard(null)
        setPhase('result')
        return
      }
      await runSession(photoUrl, setId)
    } catch (e) {
      if (isNetworkError(e) && queueRef.current) return enqueueOffline(blob)
      setStatus(`Scan failed: ${e.message}. Check your connection, then retry the same photo or retake.`)
      setPhase('failed')
    } finally { busyRef.current = false }
  }

  // Re-run the photo already uploaded, searching only the set the user picked.
  async function rescanInSet() {
    if (!session?.photo_url || !setId) return
    setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null); setPicked(null); setPriceDataByCard({})
    setPhase('polling'); setStatus('Searching that set…')
    try {
      await runSession(session.photo_url, setId)
    } catch (e) {
      setStatus(`Scan failed: ${e.message}`)
      setPhase('failed')
    }
  }

  async function runSession(photoUrl, scopeSetId, { deferResult = false } = {}) {
    setStatus('Creating scan session…')
    const sid = await createScanSession(photoUrl, scopeSetId)
    setPhase('polling')
    setStatus('Identifying your card…')
    const row = await pollScanSession(sid, (r) => {
      const secs = Math.max(0, Math.round((Date.now() - startedRef.current) / 1000))
      if (r.status === 'pending') setStatus(`Identifying your card… ${secs}s${secs > 25 ? ' — slow connection or busy scanner, still working' : ''}`)
    })
    if (!deferResult) setSession(row)
    if (row.status === 'failed') { if (!deferResult) setPhase('failed'); return { session: row, topCards: [], ocrCard: null } }

    const cands = row.candidates || {}
    const top3 = cands.top3 || []
    const resolved = []
    for (const c of top3) {
      const card = await getCardById(c.card_id)
      if (card) resolved.push({ ...card, similarity: c.similarity, card_number: c.card_number || card.card_number, subject_name: c.subject_name || card.subject_name })
    }
    if (!deferResult) setTopCards(resolved)
    let ocrFound = null

    // The printed number and name are stronger evidence than a near-tie in
    // the photo match, so they can name the card on their own.
    const ocr0 = cands.ocr || {}
    const num = ocrNumber(ocr0.raw_text) || ocr0.number
    if (num && ocr0.raw_text) {
      try {
        const found = pickOcrCard({
          rawText: ocr0.raw_text,
          cardsWithNumber: await getCardsByNumber(num),
          visionIds: resolved.map((c) => c.id),
          setId: scopeSetId,
          sets,
        })
        if (found) { ocrFound = found.card; if (!deferResult) setOcrCard(found.card) }
      } catch { /* the photo match still decides */ }
    }

    // OCR disagree: resolve the OCR-indicated card via identify_card and
    // show BOTH cards for the user to pick (no session update exists).
    const ocr = cands.ocr || {}
    if (ocr.verdict === 'disagree' && ocr.number && resolved[0]?.set_id) {
      try {
        const rows = await identifyCard({ setId: resolved[0].set_id, cardNumber: ocr.number })
        if (rows[0] && rows[0].card_id !== resolved[0].id) {
          const alt = await getCardById(rows[0].card_id)
          if (alt && !deferResult) setDisagreeCard({ ...alt, similarity: null, ocrIndicated: true })
        }
      } catch { /* disagree card is a bonus — top-3 still shows */ }
    }
    if (!deferResult) setPhase('result')
    return { session: row, topCards: resolved, ocrCard: ocrFound }
  }

  async function onCapture() {
    unlockIdentifySound() // tap gesture: unlock audio for identify/save chimes
    try { runScan(await captureBlob()) } catch (e) { setStatus(`Capture failed: ${e.message}`) }
  }

  async function onFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    try { runScan(await downscaleImage(f)) } catch (err) { setStatus(`Could not read that photo: ${err.message}`) }
    e.target.value = ''
  }

  if (viewing) {
    return (<>{savedToast && <div className="scan-saved-toast" role="status">{savedToast}</div>}<CardDetail founderProfile={founderProfile} card={viewing.card} scanSessionId={viewing.scanSessionId} onBack={closeViewing} onSaved={onSaved} onScanSaved={handleScanSaved} /></>)
  }

  if (phase === 'result' && session) {
    const cands = session.candidates || {}
    const ocr = cands.ocr || {}
    const top1 = topCards[0]
    // With a set chosen, a match from another set is not an answer.
    const visionOk = !!top1 && (isIdentified(cands) || combined?.agree === true) && (!setId || top1.set_id === setId)
    // A confident photo match that names a different card than the printed
    // number does is a real conflict: show both instead of choosing.
    const { answer, conflict } = decideAnswer({
      ocrCard: combined && !combined.agree ? null : ocrCard, top1, autoAccept: combined ? combined.agree : cands.auto_accept === true, margin: cands.margin, visionOk: combined && !combined.agree ? false : visionOk,
    })
    const identified = !!answer
    const showPickTwo = conflict || (disagreeCard && !setId && !ocrCard)
    // Not auto-accepted but the photo match has candidates: offer them as
    // tappable "Did you mean?" cards instead of a "Not identified" dead-end.
    const showCandidates = showDidYouMean({ identified, showPickTwo, topCards })
    const candidates = showCandidates ? didYouMeanCandidates(topCards, sets) : []
    const hint = ocrReadHint(ocr, topCards)
    const hintLine = hint && (
      <p className="ocr-hint">
        OCR read{hint.name ? <> <strong>{hint.name}</strong></> : null}
        {hint.name && hint.number ? ' · ' : hint.number ? ' ' : ''}
        {hint.number ? <>#{hint.number}</> : null}
      </p>
    )
    const rejectNone = () => { logFeedback('rejected_none'); setPhase('camera'); setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null); resetSides(); startCamera() }
    if (picked) {
      return (<>{savedToast && <div className="scan-saved-toast" role="status">{savedToast}</div>}<CardDetail founderProfile={founderProfile} card={picked} match={{ confidence: combined?.confidence ?? session.confidence, ocr }} scanSessionId={pickedSessionId || session.id} scanPhotos={{ front: { sessionId: frontResult?.session?.id || session.id, url: frontResult?.session?.photo_url || session.photo_url }, back: backSessionId ? { sessionId: backSessionId, url: backPhotoUrl } : null }} onBack={() => setPicked(null)} onSaved={onSaved} onScanSaved={handleScanSaved} /></>)
    }
    return (
      <div className="scan-result scan-result-clean">
        <div className="scan-result-head"><h2>Scan result</h2><span className="muted small">{identified ? 'Identified' : showCandidates ? 'Pick the match' : 'Needs a closer look'}</span></div>
        {combined ? (
          <section className="scan-sides-result" aria-label="Front and back scan">
            <div className="scan-sides-photos">
              {frontResult?.session?.photo_url && <figure><img className="scan-photo" src={frontResult.session.photo_url} alt="Card front" /><figcaption>Front</figcaption></figure>}
              {combined.backTop && frontResult && <figure><img className="scan-photo" src={backPhotoUrl} alt="Card back" /><figcaption>Back</figcaption></figure>}
            </div>
            <p className={combined.agree ? 'ocr ok' : 'ocr warn'} role="status">
              {combined.agree
                ? `✓ Front and back agree${combined.confidence != null ? ` — ${Math.round(combined.confidence * 100)}% combined match` : ''}`
                : '⚠ Front and back matched different cards — check the pick below'}
            </p>
          </section>
        ) : session.photo_url && <img className="scan-photo" src={session.photo_url} alt="Scanned card" />}
        {showCandidates ? (
          <section className="did-you-mean" aria-label="Possible matches">
            <h3>Did you mean?</h3>
            <p className="muted">We couldn&apos;t auto-confirm this one — tap the card that matches yours.</p>
            {hintLine}
            {candidates.map(({ card: c, rank, name, number, setName, similarityPct }) => (
              <button
                key={c.id}
                className="candidate-card"
                onClick={() => { logFeedback('picked_candidate', c.id, rank); awardLocalXp('verified_scan'); pickCard(c) }}
                aria-label={`Pick ${name}${number ? ` number ${number}` : ''}${setName ? ` from ${setName}` : ''}${similarityPct != null ? `, ${similarityPct}% match` : ''}`}
              >
                <PickThumb cardId={c.id} />
                <span className="candidate-main">
                  <span className="candidate-name"><span className="candidate-rank">#{rank}</span> {name}</span>
                  {(number || setName) && (
                    <span className="candidate-meta">{[number ? `#${number}` : '', setName].filter(Boolean).join(' · ')}</span>
                  )}
                  <PriceEstimate card={c} data={priceDataByCard[c.id] || null} compact fetchIfMissing={false} />
                </span>
                {similarityPct != null && <span className="candidate-sim">{similarityPct}% match</span>}
              </button>
            ))}
            <button className="btn-ghost" onClick={rejectNone}>None of these</button>
          </section>
        ) : !identified && !showPickTwo && (
          <div className="not-identified" role="status">
            <h3>Not identified</h3>
            {hintLine}
            <p>We couldn&apos;t tell for sure which card this is, so nothing was confirmed automatically. {setId ? 'Pick it from the set below, or retake the photo.' : 'Choose its set below, or retake the photo flat, without glare.'}</p>
          </div>
        )}
        {(identified || showPickTwo) && hintLine}
        {!identified && (
        <details className="scan-set-tools manual-lookup-fallback" open={!showCandidates}>
          <summary>Manual lookup — set + card number</summary>
          <p className="muted small">Only shown because this scan couldn't be confirmed. Identify/price here; scan the card to add it to your collection.</p>
        <SetPicker sets={sets} value={setId} onChange={setSetId} />
        {setId && !identified && session.photo_url && !(cands.scope?.applied === true && cands.scope.set_id === setId) && (
          <button className="btn-primary" onClick={rescanInSet}>Search this set with my photo</button>
        )}
        {cands.scope?.set_id && cands.scope.applied === false && (
          <p className="muted">That set has no photo references yet, so all sets were searched.</p>
        )}
        {setId && <SetMatches setId={setId} candidates={topCards} ocr={ocr} onPick={(c) => { logFeedback('corrected_search', c.id); awardLocalXp('verified_scan'); pickCard(c) }} renderThumb={(id) => <PickThumb key={id} cardId={id} />} />}
        </details>
        )}
        <div className="ocr-line">
          {ocr.verdict === 'agree' && <span className="ocr ok">✓ OCR verified — name &amp; number match</span>}
          {ocr.verdict === 'disagree' && <span className="ocr warn">⚠ OCR disagrees with the top match — pick the right card</span>}
          {ocr.verdict === 'unknown' && <span className="ocr muted">Couldn&apos;t confirm a card number from the photo</span>}
          {identified && session.confidence != null && <span className="muted"> · Confidence {Math.round(session.confidence * 100)}%</span>}
        </div>

        {showPickTwo && (
          <div className="pick-two">
            <h3>Which card is this?</h3>
            <p className="muted">OCR read a different card number than the top photo match. Tap the right one.</p>
            {[top1, conflict ? ocrCard : disagreeCard].filter(Boolean).map((c) => (
              <button key={c.id} className="pick-card" onClick={() => { if (c === top1) logFeedback('confirmed_top1', c.id); else logFeedback('picked_candidate', c.id, 2); awardLocalXp('verified_scan'); pickCard(c) }}>
                <PickThumb cardId={c.id} />
                <span className="candidate-main">
                  <span>#{c.card_number} {c.subject_name || c.name}{c.ocrIndicated ? ' — OCR match' : ' — Photo match'}</span>
                  <PriceEstimate card={c} data={priceDataByCard[c.id] || null} compact fetchIfMissing={false} />
                </span>
              </button>
            ))}
          </div>
        )}

        {identified && !showPickTwo && (
          <div className="top-match">
            <p className="detected-pill">Card detected ✓</p><div className="scan-result-pills"><span className="scan-pill">◆ Identified</span>{session.confidence != null && <span className="scan-pill">⚡ {Math.round(session.confidence * 100)}% match</span>}</div>
            <button className="pick-card" onClick={() => {
              if (answer === topCards[0]) logFeedback('confirmed_top1', answer.id)
              else { const r = topCards.indexOf(answer); if (r >= 0) logFeedback('picked_candidate', answer.id, r + 1); else logFeedback('corrected_search', answer.id) }
              awardLocalXp('verified_scan'); pickCard(answer)
            }}>
              <PickThumb cardId={answer.id} />
              <span>#{answer.card_number} {answer.subject_name || answer.name}{answer === ocrCard ? ' — matched by printed number and name' : ` — ${Math.round((answer.similarity ?? session.confidence ?? 0) * 100)}%`}</span>
            </button>
            <PriceEstimate card={answer} data={priceDataByCard[answer.id] || null} triggerLookup scanSessionId={session.id} />
            <div className="scan-sticky-actions">
              <button className="btn-primary add-collection-btn" onClick={() => { if (answer === topCards[0]) logFeedback('confirmed_top1', answer.id); else logFeedback('corrected_search', answer.id); awardLocalXp('verified_scan'); pickCard(answer) }}>+ Add to Collection</button>
              <button className="btn-ghost" onClick={() => { logFeedback('abandoned_result'); setPhase('camera'); setSession(null); setTopCards([]); setOcrCard(null); resetSides(); startCamera() }}>Rescan</button>
            </div>
            <p className="muted small">Opens details to confirm before saving — nothing is added yet.</p>
          </div>
        )}

        {/* When not identified, the "Did you mean?" cards above replace this
            list; it remains for the identified / pick-two flows. */}
        {topCards.length > 0 && (identified || showPickTwo) && (!identified || topCards.length > 1) && (
          <details className="top3 top-matches-fold">
            <summary>Top matches</summary>
            {didYouMeanCandidates(topCards, sets).map(({ card: c, rank, name, number, setName, similarityPct }) => (
              <button key={c.id} className="top3-row" onClick={() => { if (rank === 1 && identified) logFeedback('confirmed_top1', c.id); else logFeedback('picked_candidate', c.id, rank); awardLocalXp('verified_scan'); pickCard(c) }}>
                <PickThumb cardId={c.id} />
                <span className="candidate-main">
                  <span className="candidate-name">#{rank} {number ? `#${number} ` : ''}{name}</span>
                  {setName && <span className="candidate-meta">{setName}</span>}
                  <PriceEstimate card={c} data={priceDataByCard[c.id] || null} compact fetchIfMissing={false} />
                </span>
                <span className="muted">{similarityPct != null ? `${similarityPct}%` : ''}</span>
              </button>
            ))}
            {identified && cands.margin != null && topCards.length >= 2 && (
              <p className="muted">Margin between #1 and #2: {(cands.margin * 100).toFixed(1)}% — {cands.margin < 0.05 ? 'close call, check carefully' : 'clear match'}</p>
            )}
          </details>
        )}

        {topCards.length === 0 && <p className="muted">No matches. Try a clearer, straight-on photo, or look the card up by set and number.</p>}
        {!identified && (
          <div className="scan-sticky-actions">
            {(showCandidates || topCards.length > 0 || showPickTwo) && (
              <button className="btn-ghost" onClick={rejectNone}>None of these</button>
            )}
            <button className="btn-primary" onClick={() => { setPhase('camera'); setSession(null); setTopCards([]); setDisagreeCard(null); setOcrCard(null); resetSides(); startCamera() }}>Scan another card</button>
          </div>
        )}
      </div>
    )
  }

  if (phase === 'failed') {
    return (
      <div className="scan-state">
        <h2>Scan didn&apos;t work</h2>
        <p>{status}</p>
        {lastBlobRef.current && <button className="btn-primary" onClick={() => runScan(lastBlobRef.current)}>Retry same photo</button>}
        <button className="btn-ghost" onClick={() => { setPhase('camera'); startCamera() }}>Retake photo</button>
        <button className="btn-ghost" onClick={() => fileRef.current?.click()}>Upload a photo instead</button>
        <details className="manual-lookup-fallback" open>
          <summary>Manual lookup — set + card number</summary>
          <p className="muted small">Identify/price only — scan the card to add it to your collection.</p>
          <SetPicker sets={sets} value={setId} onChange={setSetId} />
          {setId && <SetMatches setId={setId} candidates={[]} ocr={{}} onPick={(c) => setViewing({ card: c, scanSessionId: null, photoUrl: null })} renderThumb={(id) => <PickThumb key={id} cardId={id} />} />}
        </details>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
      </div>
    )
  }

  if (phase === 'uploading' || phase === 'polling') {
    return (
      <div className="scan-state" role="status" aria-live="polite">
        <div className="spinner" />
        <h2>{status}</h2>
        <p className="muted">Captured ✓ · usually a few seconds. Don&apos;t close the app — slow networks keep waiting, no need to tap again.</p>
      </div>
    )
  }

  return (
    <div className="scanner scanner-clean scanner-first">
      {scanMode === 'bulk' ? (
        <><BulkScan setId={setId} onSaved={onSaved} /><div className="scan-toggles-below">
      <div className="segmented-tabs scan-mode-tabs" role="tablist" aria-label="Scan mode">
        {[['single', 'Single card'], ['bulk', 'Bulk / binder']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={scanMode === id}
            className={scanMode === id ? 'segmented-tab on' : 'segmented-tab'} onClick={() => setScanMode(id)}>{label}</button>
        ))}
        <button type="button" className="segmented-tab scan-upload-tab" onClick={() => fileRef.current?.click()}>Upload photo</button>
      </div>
      {scanMode === 'single' && (
        <div className="segmented-tabs scan-side-tabs" role="tablist" aria-label="Card sides to scan">
          {SIDE_MODES.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={sideMode === id}
              className={sideMode === id ? 'segmented-tab on' : 'segmented-tab'}
              onClick={() => { setSideMode(id); resetSides(); setStatus('') }}>{label}</button>
          ))}
        </div>
      )}
      {scanMode === 'single' && sideMode === 'front-back' && (
        <p className="scan-side-step" role="status">
          {sideStep === 'front' ? 'Step 1 of 2 — capture the FRONT' : 'Step 2 of 2 — flip it, capture the BACK'}
          {sideStep === 'back' && <> <button type="button" className="btn-ghost" onClick={() => { resetSides(); setStatus('') }}>Start over</button></>}
        </p>
      )}
      </div></>
      ) : (<>
      <div className="viewfinder">
        {camError ? (
          <div className="cam-error">
            <p>{camError}</p>
            <button className="btn-primary" onClick={startCamera}>Retry camera</button>
          </div>
        ) : (
          <video ref={videoRef} autoPlay playsInline muted />
        )}
        <div className="card-guide"><span className="guide-corner tl" /><span className="guide-corner tr" /><span className="guide-corner bl" /><span className="guide-corner br" /><span className="scan-line" /></div>
        <button className="scan-flash scan-flash-overlay" onClick={toggleFlash} aria-label="Toggle flash" aria-pressed={flashOn}><Icon name="bolt" size={20} /></button>
        <p className={`guide-hint quality-${quality?.level || 'unknown'}`} role="status" aria-live="polite">{sideMode === 'front-back' ? (sideStep === 'front' ? 'Line up the FRONT inside the frame' : 'Flip the card — line up the BACK') : (quality?.message || 'Line the card up inside the frame — front or back')}</p>
        {captured && <div className="capture-flash" aria-hidden="true" />}
        <div className="scan-control-bar">
          <button className="gallery-btn" onClick={() => fileRef.current?.click()} aria-label="Upload from gallery"><Icon name="photo" /><span>Upload</span></button>
          <button className="capture-btn" onClick={onCapture} aria-label="Capture" disabled={!!camError} />
          <button className="gallery-btn bulk-btn" onClick={() => setScanMode('bulk')} aria-label="Bulk scan"><Icon name="cards" /><span>Bulk</span></button>
        </div>
      </div>
      <div className="scan-toggles-below">
      <div className="segmented-tabs scan-mode-tabs" role="tablist" aria-label="Scan mode">
        {[['single', 'Single card'], ['bulk', 'Bulk / binder']].map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={scanMode === id}
            className={scanMode === id ? 'segmented-tab on' : 'segmented-tab'} onClick={() => setScanMode(id)}>{label}</button>
        ))}
        <button type="button" className="segmented-tab scan-upload-tab" onClick={() => fileRef.current?.click()}>Upload photo</button>
      </div>
      {scanMode === 'single' && (
        <div className="segmented-tabs scan-side-tabs" role="tablist" aria-label="Card sides to scan">
          {SIDE_MODES.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={sideMode === id}
              className={sideMode === id ? 'segmented-tab on' : 'segmented-tab'}
              onClick={() => { setSideMode(id); resetSides(); setStatus('') }}>{label}</button>
          ))}
        </div>
      )}
      {scanMode === 'single' && sideMode === 'front-back' && (
        <p className="scan-side-step" role="status">
          {sideStep === 'front' ? 'Step 1 of 2 — capture the FRONT' : 'Step 2 of 2 — flip it, capture the BACK'}
          {sideStep === 'back' && <> <button type="button" className="btn-ghost" onClick={() => { resetSides(); setStatus('') }}>Start over</button></>}
        </p>
      )}
      </div>
      <button type="button" className="btn-ghost scan-sound-toggle" aria-pressed={soundOn}
        onClick={() => { const next = !soundOn; setSoundOn(next); setScanSoundEnabled(next); if (next) { unlockIdentifySound(); playIdentifySound(null) } }}>
        {soundOn ? '🔊 Identify sound on' : '🔇 Identify sound off'}
      </button>
      {savedToast && <div className="scan-saved-toast" role="status">{savedToast}</div>}
      {status && <p className="scan-status">{status}</p>}
      {queued > 0 && (
        <section className="offline-queue" aria-label="Photos waiting for a connection">
          <p><b>{queued} photo{queued === 1 ? '' : 's'} waiting for a connection.</b> They scan automatically when you're back online.</p>
          <button type="button" className="btn-ghost" onClick={drainQueue}>Retry now</button>
        </section>
      )}
      {ready.length > 0 && (
        <section className="offline-ready" aria-label="Scans finished after reconnecting">
          <h2>Scanned while offline</h2>
          {ready.map((r) => (
            <button key={r.id} type="button" className="scan-history-chip" disabled={!r.card}
              onClick={() => { rememberScan(r.card); setViewing({ card: r.card, scanSessionId: r.sessionId, photoUrl: r.photoUrl }); setReady((x) => x.filter((y) => y.id !== r.id)) }}>
              <b>{r.card ? `${r.card.card_number ? `#${r.card.card_number} ` : ''}${r.card.subject_name || r.card.name}` : 'Not identified'}</b>
              <span>{r.card ? (r.confident ? 'Tap to review and add' : 'Check this match before adding') : 'Retake this card'}</span>
            </button>
          ))}
          <p className="muted small">Nothing is saved to your collection until you confirm each card.</p>
        </section>
      )}
      <ScanHistoryStrip userId={userId} refreshKey={historyTick} onOpen={openFromHistory} />
      </>)}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
    </div>
  )
}

function PickThumb({ cardId }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    getCardImage(cardId).then((r) => r ? getSignedImageUrl(r.storage_path) : null)
      .then((url) => { if (live) setSrc(url) }).catch(() => { if (live) setSrc(null) })
    return () => { live = false }
  }, [cardId])
  return src ? <img src={src} alt="" /> : <span className="thumb-missing">—</span>
}
