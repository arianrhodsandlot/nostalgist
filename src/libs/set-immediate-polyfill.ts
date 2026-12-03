import { overrideProperty } from './utils.ts'

const originalSetImmediate = (globalThis as any).setImmediate
let setImmediateChannel: MessageChannel | null = null
const setImmediateQueue: (() => void)[] = []
let users = 0
let restoreSetImmediate: (() => void) | undefined

function immediatePolyfill(callback: (...args: any[]) => void, ...args: any[]) {
  if (typeof originalSetImmediate === 'function') {
    return originalSetImmediate(callback, ...args)
  }

  if (typeof MessageChannel !== 'undefined') {
    if (!setImmediateChannel) {
      setImmediateChannel = new MessageChannel()
      setImmediateChannel.port1.addEventListener('message', () => {
        const fn = setImmediateQueue.shift()
        if (fn) {
          try {
            fn()
          } catch {}
        }
      })
      setImmediateChannel.port1.start()
    }
    setImmediateQueue.push(() => callback(...args))
    setImmediateChannel.port2.postMessage(0)
    return 0
  }

  return setTimeout(() => callback(...args), 0)
}

export function installSetImmediatePolyfill() {
  const browser = globalThis as any
  if (browser.setImmediate !== immediatePolyfill && typeof browser.setImmediate === 'function') {
    return
  }
  if (browser.setImmediate !== immediatePolyfill) {
    restoreSetImmediate = overrideProperty(browser, 'setImmediate', immediatePolyfill)
    if (!restoreSetImmediate) {
      return
    }
  }
  users += 1
  return () => {
    users -= 1
    if (users === 0) {
      restoreSetImmediate?.()
      restoreSetImmediate = undefined
    }
  }
}
