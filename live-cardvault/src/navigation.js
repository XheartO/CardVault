// Shared in-app back navigation.
//
// Screens register the action that returns to the previous screen. The
// visible Back button, browser Back, and native Android Back all call
// goBack(), so they can never disagree about what "back" means. The
// highest-priority handler wins (card detail > chat > profile > nested
// Explore/Collection screens > tab history); ties go to the most recently
// registered handler.

const handlers = new Map()
const listeners = new Set()
let sequence = 0

function snapshot() {
  const top = topHandler()
  return {
    canGoBack: !!top,
    label: top?.label || 'Back',
    visible: !!top && top.visible !== false,
    depth: handlers.size,
  }
}

function emit() {
  const state = snapshot()
  listeners.forEach((listener) => listener(state))
}

function topHandler() {
  let top = null
  for (const entry of handlers.values()) {
    if (!top || entry.priority > top.priority ||
        (entry.priority === top.priority && entry.sequence > top.sequence)) top = entry
  }
  return top
}

/** Register (or replace) a back action. Returns an unregister function. */
export function registerBackHandler(id, handler, { priority = 0, label = 'Back', visible = true } = {}) {
  if (!id || typeof handler !== 'function') return () => {}
  handlers.set(id, { id, handler, priority, label, visible, sequence: ++sequence })
  emit()
  return () => {
    if (handlers.get(id)?.handler === handler) {
      handlers.delete(id)
      emit()
    }
  }
}

export function unregisterBackHandler(id) {
  if (handlers.delete(id)) emit()
}

export function subscribeBack(listener) {
  listeners.add(listener)
  listener(snapshot())
  return () => listeners.delete(listener)
}

export function backState() {
  return snapshot()
}

/** Run the top back action. Returns true when a screen handled it. */
export function goBack() {
  const top = topHandler()
  if (!top) return false
  top.handler()
  return true
}

/** Test-only reset so registry cases cannot leak into each other. */
export function resetBackHandlers() {
  handlers.clear()
  emit()
}
