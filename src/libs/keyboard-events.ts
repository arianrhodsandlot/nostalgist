const interactableElements = [
  globalThis.HTMLAnchorElement,
  globalThis.HTMLButtonElement,
  globalThis.HTMLDetailsElement,
  globalThis.HTMLInputElement,
  globalThis.HTMLSelectElement,
  globalThis.HTMLTextAreaElement,
].filter(Boolean)

function isInteractable(element?: EventTarget | null) {
  return element && interactableElements.some((clazz) => element instanceof clazz)
}

/** Points Emscripten's keyboard handlers at the target that should be receiving them, and wraps them so that the
 * config's `respondToGlobalEvents` is honored. */
export function updateKeyboardEventHandlers(
  JSEvents: any,
  { element, respondToGlobalEvents }: { element: HTMLCanvasElement; respondToGlobalEvents: boolean },
) {
  if (!respondToGlobalEvents) {
    if (!element.getAttribute('tabindex')) {
      element.tabIndex = -1
    }
    element.focus()
    element.addEventListener('click', () => {
      element.focus()
    })
  }

  // Emscripten module may register keyboard events to document or canvas.
  // Versions before 1.16.0 will use document while newer versions will use canvas.
  // Let's modify the default event liseners as needed
  const keyboardEvents = new Set(['keydown', 'keypress', 'keyup'])
  const globalKeyboardEventHandlers = JSEvents.eventHandlers.filter(
    ({ eventTypeString, target }: { eventTypeString: string; target: Document | Element }) =>
      keyboardEvents.has(eventTypeString) && (target === document || target === element),
  )
  for (const globalKeyboardEventHandler of globalKeyboardEventHandlers) {
    const { eventTypeString, handlerFunc, target } = globalKeyboardEventHandler
    JSEvents.registerOrRemoveHandler({ eventTypeString, target })
    JSEvents.registerOrRemoveHandler({
      ...globalKeyboardEventHandler,
      handlerFunc: (...args: [KeyboardEvent]) => {
        const [event] = args
        const target = event?.target
        const isValidEmulatorInput = respondToGlobalEvents ? !isInteractable(target) : target === element
        if (isValidEmulatorInput) {
          handlerFunc(...args)
        }
      },
      target: respondToGlobalEvents ? document : element,
    })
  }
}
