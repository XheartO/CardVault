import React, { useEffect, useState } from 'react'
import { dismissInstall, isIOS, shouldOfferInstall } from './pwa.js'
import './pwa.css'

// "Install IridesMint" card. Android/Chrome: captures beforeinstallprompt
// and fires the real install dialog from our button. iOS Safari has no
// such API, so it shows the Share -> Add to Home Screen steps instead.
// Dismissal snoozes it for 14 days; installed/native shells never see it.
export default function InstallPrompt() {
  const [deferred, setDeferred] = useState(null)
  const [visible, setVisible] = useState(false)
  const ios = isIOS(window)

  useEffect(() => {
    if (!shouldOfferInstall({ storage: window.localStorage })) return undefined
    let timer = null
    const reveal = () => { timer = setTimeout(() => setVisible(true), 2500) }
    const onPrompt = (event) => {
      event.preventDefault()
      setDeferred(event)
      reveal()
    }
    const onInstalled = () => { setVisible(false); setDeferred(null) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    if (ios) reveal() // no beforeinstallprompt on iOS; offer the steps
    return () => {
      if (timer) clearTimeout(timer)
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [ios])

  if (!visible || (!deferred && !ios)) return null

  const close = () => {
    dismissInstall(window.localStorage)
    setVisible(false)
  }

  const install = async () => {
    if (!deferred) return
    deferred.prompt()
    const choice = await deferred.userChoice.catch(() => null)
    setDeferred(null)
    setVisible(false)
    if (choice?.outcome !== 'accepted') dismissInstall(window.localStorage)
  }

  return (
    <div className="pwa-install" role="dialog" aria-label="Install IridesMint">
      <img className="pwa-install-icon" src="/icons/icon-192.png" alt="" width="48" height="48" />
      <div className="pwa-install-copy">
        <strong>Install IridesMint</strong>
        <span>
          {deferred
            ? 'Full-screen app on your home screen — no app store needed.'
            : 'Tap Share, then “Add to Home Screen” for the full-screen app.'}
        </span>
      </div>
      {deferred && (
        <button type="button" className="pwa-install-btn" onClick={install}>Install</button>
      )}
      <button type="button" className="pwa-install-close" aria-label="Not now" onClick={close}>×</button>
    </div>
  )
}
