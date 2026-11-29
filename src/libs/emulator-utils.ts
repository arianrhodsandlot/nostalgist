import { ResolvableFile } from '../classes/resolvable-file.ts'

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
          exit: _emscripten_force_exit
        })`,
    )
    .replace(
      'return moduleRtn;',
      `return moduleRtn.then((Module) => ({
          AL: typeof AL === 'undefined' ? null: AL,
          Browser: typeof Browser === 'undefined' ? null: Browser,
          JSEvents,
          exit: _emscripten_force_exit,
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
