/**
 * Records every listener that Emscripten registers on `globalThis`, `document` or the canvas while the emulator boots,
 * so that they can all be removed again on exit instead of leaking into the host page.
 */
export class GlobalEventListeners {
  private readonly listeners = new Map<EventTarget, Parameters<EventTarget['addEventListener']>[]>()
  private readonly targets: EventTarget[] = []

  record(...eventTargets: EventTarget[]) {
    for (const eventTarget of [globalThis, document, ...eventTargets]) {
      this.targets.push(eventTarget)
      eventTarget.addEventListener = (...args: Parameters<EventTarget['addEventListener']>) => {
        const value = this.listeners.get(eventTarget) || []
        value.push(args)
        this.listeners.set(eventTarget, value)
        return EventTarget.prototype.addEventListener.apply(eventTarget, args)
      }
    }
  }

  removeAll() {
    for (const [eventTarget, eventListeners] of this.listeners) {
      for (const args of eventListeners) {
        eventTarget.removeEventListener(...args)
      }
    }
    this.listeners.clear()
  }

  /** Undoes `record`, which only removes the `addEventListener` overrides, not the listeners they registered. */
  restore() {
    for (const eventTarget of this.targets) {
      // @ts-expect-error this deletes the `addEventListener` override attached in `record`
      delete eventTarget.addEventListener
    }
  }
}
