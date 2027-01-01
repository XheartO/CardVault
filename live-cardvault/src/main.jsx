import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import InstallPrompt from './InstallPrompt.jsx'
import { registerServiceWorker } from './pwa.js'
import './styles.css'

registerServiceWorker()

// A render crash must never blank the app silently (Dec 18, 2026).
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) { console.error('IridesMint render error:', error) }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', background: '#050507', color: '#f5f3ff', padding: 24, textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
        <div>
          <h1 style={{ fontSize: 22 }}>Something hiccuped</h1>
          <p style={{ opacity: 0.75 }}>IridesMint hit a display error. Your collection is safe.</p>
          <button type="button" onClick={() => window.location.reload()}
            style={{ marginTop: 16, padding: '12px 22px', borderRadius: 999, border: 0, fontWeight: 700, background: 'linear-gradient(90deg,#22d3ee,#a855f7,#ec4899)', color: '#050507' }}>
            Reload
          </button>
        </div>
      </div>
    )
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><ErrorBoundary><App /><InstallPrompt /></ErrorBoundary></React.StrictMode>,
)
