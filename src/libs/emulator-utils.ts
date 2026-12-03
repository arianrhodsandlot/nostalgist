import { ResolvableFile } from '../classes/resolvable-file.ts'
import { overrideProperty, restoreProperty } from './utils.ts'

export function recordCanvasChanges(canvas: HTMLCanvasElement, restorers: (() => void)[]) {
  const properties = ['getContext', 'getContextSafariWebGL2Fixed', 'GLctxObject'] as const
  const previous = properties.map((key) => Object.getOwnPropertyDescriptor(canvas, key))
  const { getContext } = canvas
  const contexts = new Map<object, PropertyDescriptorMap>()
  let recording = true
  function trackContext(this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
    const context = Reflect.apply(getContext, this, args)
    if (recording && context && !contexts.has(context)) {
      contexts.set(context, Object.getOwnPropertyDescriptors(context))
    }
    return context
  }
  const restoreRecorder = overrideProperty(canvas, 'getContext', trackContext)

  return () => {
    recording = false
    restoreRecorder?.()
    for (const [index, key] of properties.entries()) {
      const restore = restoreProperty(canvas, key, previous[index])
      if (restore) {
        restorers.push(restore)
      }
    }
    for (const [context, descriptors] of contexts) {
      for (const key of Reflect.ownKeys(context)) {
        const restore = restoreProperty(context, key, Object.hasOwn(descriptors, key) ? descriptors[key] : undefined)
        if (restore) {
          restorers.push(restore)
        }
      }
    }
    contexts.clear()
  }
}

// RetroArch's own clean-up of its sound and of what it set up in the page (listeners, observers and timers), which the
// emulator calls when it exits. Shutting RetroArch down with `_emscripten_force_exit` skips them, and whatever they
// would have removed keeps the emulator, and the game in its memory, alive
const cleanupFunctions = `freeAudio: typeof _RWebAudioFree === 'function' ? _RWebAudioFree : null,
          freeBrowser: typeof PlatformEmscriptenFreeBrowser === 'function' ? PlatformEmscriptenFreeBrowser : null,`

async function patchCoreJs({ js, name }: { js: ResolvableFile; name: string }) {
  name = name.replaceAll('-', '_')
  const jsText = await js.getText()
  const jsContent = jsText
    .replace('var setImmediate', '')
    .replace(
      'readyPromiseResolve(Module)',
      `readyPromiseResolve({
          AL: typeof AL === 'undefined' ? null: AL,
          Browser: typeof Browser === 'undefined' ? null: Browser,
          JSEvents,
          Module,
          exit: _emscripten_force_exit,
          ${cleanupFunctions}
        })`,
    )
    .replace(
      'return moduleRtn;',
      `return moduleRtn.then((Module) => ({
          AL: typeof AL === 'undefined' ? null: AL,
          Browser: typeof Browser === 'undefined' ? null: Browser,
          JSEvents,
          exit: _emscripten_force_exit,
          ${cleanupFunctions}
          ...Module,
        }));`,
    )
  return `${jsContent};
    export function getEmscripten({ Module }) {
      const fnA = (typeof libretro_${name} === "function") ? libretro_${name} : null;
      const fnB = (typeof ${name} === "function") ? ${name} : null;

      const factory = fnA || fnB;

      return factory ? factory(Module) : null;
    }
    `
}

export async function importCoreJsAsESM({ js, name }: { js: ResolvableFile; name: string }) {
  const jsContent = await patchCoreJs({ js, name })
  const jsResolvable = await ResolvableFile.create({ blobType: 'application/javascript', raw: jsContent })
  const jsObjectUrl = jsResolvable.getObjectUrl()

  try {
    return await import(/* @vite-ignore */ /* webpackIgnore: true */ jsObjectUrl)
  } catch {
    // a dirty hack for using with SystemJS, for example, in StackBlitz
    return await new Function(`return import('${jsObjectUrl}')`)()
  } finally {
    jsResolvable.dispose()
  }
}
