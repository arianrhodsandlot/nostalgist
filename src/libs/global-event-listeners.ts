import { overrideProperty } from './utils.ts'

/**
 * Records every listener that Emscripten registers on `globalThis`, `document` or the canvas while the emulator boots,
 * so that they can all be removed again on exit instead of leaking into the host page.
 */
export class GlobalEventListeners {
  private readonly listeners = new Map<EventTarget, Parameters<EventTarget['removeEventListener']>[]>()
  private readonly restorers: (() => void)[] = []

  record(...eventTargets: EventTarget[]) {
    for (const eventTarget of eventTargets) {
      const { addEventListener } = eventTarget
      const listeners: Parameters<EventTarget['removeEventListener']>[] = []
      let recording = true
      const add = new Proxy(addEventListener, {
        apply(original, target, args: Parameters<EventTarget['addEventListener']>) {
          Reflect.apply(original, target, args)
          if (recording && target === eventTarget) {
            const [type, listener, options] = args
            listeners.push([type, listener, typeof options === 'boolean' ? options : Boolean(options?.capture)])
          }
        },
      })
      const restore = overrideProperty(eventTarget, 'addEventListener', add)
      if (!restore) {
        continue
      }
      this.restorers.push(() => {
        recording = false
        restore()
      })
      this.listeners.set(eventTarget, listeners)
    }
  }

  removeAll() {
    for (const [eventTarget, eventListeners] of this.listeners) {
      for (const args of eventListeners) {
        try {
          eventTarget.removeEventListener(...args)
        } catch {}
      }
      eventListeners.length = 0
    }
    this.listeners.clear()
  }

  /** Undoes `record`, which only removes the `addEventListener` overrides, not the listeners they registered. */
  restore() {
    for (const restore of this.restorers.splice(0).toReversed()) {
      restore()
    }
  }
}
