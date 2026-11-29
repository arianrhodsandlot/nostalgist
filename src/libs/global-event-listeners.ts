/**
 * Records every listener that Emscripten registers on `globalThis` or `document` while the emulator boots, so that
 * they can all be removed again on exit instead of leaking into the host page.
 */
export class GlobalEventListeners {
  private readonly listeners = new Map<EventTarget, Record<string, EventListenerOrEventListenerObject>>()

  record() {
    for (const eventTarget of [globalThis, document]) {
      eventTarget.addEventListener = (...args: [string, any]) => {
        const [type, listener] = args
        const value = this.listeners.get(eventTarget) || {}
        value[type] = listener
        this.listeners.set(eventTarget, value)
        return EventTarget.prototype.addEventListener.apply(eventTarget, args)
      }
    }
  }

  removeAll() {
    for (const [eventTarget, eventListeners] of this.listeners) {
      for (const eventType in eventListeners) {
        eventTarget.removeEventListener(eventType, eventListeners[eventType])
      }
    }
  }

  /** Undoes `record`, which only removes the `addEventListener` overrides, not the listeners they registered. */
  restore() {
    for (const [eventTarget] of this.listeners) {
      // @ts-expect-error this deletes the `addEventListener` override attached in `record`
      delete eventTarget.addEventListener
    }
  }
}
