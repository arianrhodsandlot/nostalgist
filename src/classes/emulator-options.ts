import { normalizeCheat } from '../libs/cheats.ts'
import { getGlobalOptions } from '../libs/options.ts'
import { generateValidFileName, getResult, merge } from '../libs/utils.ts'
import { volumeToDecibels } from '../libs/volume.ts'
import type { NostalgistCheat, NostalgistLogHandler, NostalgistOptions } from '../types/nostalgist-options.ts'
import type { RetroArchEmscriptenModuleOptions } from '../types/retroarch-emscripten.ts'
import { ResolvableFile, type ResolvableFileInput } from './resolvable-file.ts'

// Copied from https://github.com/sindresorhus/is-plain-obj/blob/main/index.js
function isPlainObject(value: unknown) {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const prototype = Object.getPrototypeOf(value)
  return (
    (prototype === null || prototype === Object.prototype || Object.getPrototypeOf(prototype) === null) &&
    !(Symbol.toStringTag in value) &&
    !(Symbol.iterator in value)
  )
}

function isValidCacheKey(cacheKey: unknown) {
  return typeof cacheKey === 'string' || isPlainObject(cacheKey)
}

function getCacheStore() {
  return {
    bios: new Map<NonNullable<NostalgistOptions['bios']>, EmulatorOptions['bios']>(),
    core: new Map<NonNullable<NostalgistOptions['core']>, EmulatorOptions['core']>(),
    rom: new Map<NonNullable<NostalgistOptions['rom']>, EmulatorOptions['rom']>(),
    shader: new Map<NonNullable<NostalgistOptions['shader']>, EmulatorOptions['shader']>(),
    sram: new Map<NonNullable<NostalgistOptions['sram']>, EmulatorOptions['sram']>(),
    state: new Map<NonNullable<NostalgistOptions['state']>, EmulatorOptions['state']>(),
  }
}

export class EmulatorOptions {
  static readonly cacheStorage = getCacheStore()
  beforeLaunch?: (() => Promise<void> | void) | undefined
  bios: ResolvableFile[] = []
  cache = { bios: false, core: false, rom: false, shader: false, sram: false, state: false }
  cheats: NostalgistCheat[] = []
  core: {
    /** the name of core */
    name: string

    /** the core's resolvable js file */
    js?: ResolvableFile

    /** the core's resolvable wasm file */
    wasm?: ResolvableFile
  } = { name: '' }
  element: HTMLCanvasElement
  /**
   * An option to override the `Module` object for Emscripten. See [Module object](https://emscripten.org/docs/api_reference/module.html).
   *
   * This is a low level option and not well tested, so use it at your own risk.
   */
  emscriptenModule: RetroArchEmscriptenModuleOptions
  onLog?: NostalgistLogHandler | undefined
  respondToGlobalEvents: boolean
  rom: ResolvableFile[] = []
  shader: ResolvableFile[] = []
  signal?: AbortSignal | undefined
  /**
   *
   * The size of the canvas element.
   * If it's `'auto'`, the canvas element will keep its original size, or it's width and height will be updated as specified.
   */
  size?: 'auto' | { height: number; width: number }

  sram?: ResolvableFile | undefined

  sramType?: 'sav' | 'srm'

  state?: ResolvableFile | undefined

  multiDisc?: boolean | undefined

  multiDiscRom?: Map<number, ResolvableFileInput> | undefined

  multiDiscIndex?: number | undefined

  waitForInteraction: ((params: { done: () => void }) => void) | undefined

  /**
   * RetroArch config.
   * Not all options can make effects in browser.
   */
  get retroarchConfig(): NostalgistOptions['retroarchConfig'] {
    const options: NostalgistOptions['retroarchConfig'] = {}
    const { retroarchConfig, volume } = this.getOptions()
    merge(options, getGlobalOptions().retroarchConfig, retroarchConfig)
    if (volume !== undefined) {
      options.audio_volume = volumeToDecibels(volume)
    }
    return options
  }

  /**
   * RetroArch core config.
   * Not all options can make effects in browser.
   */
  get retroarchCoreConfig() {
    const options = {}
    const { retroarchCoreConfig } = this.getOptions()
    merge(options, getGlobalOptions().retroarchCoreConfig, retroarchCoreConfig)
    return options as typeof retroarchCoreConfig
  }

  get style() {
    const { element, style } = this.getOptions()
    const defaultAppearanceStyle: Partial<CSSStyleDeclaration> = {
      backgroundColor: 'black',
      imageRendering: 'pixelated',
    }

    if (element) {
      merge(defaultAppearanceStyle, style)
      return defaultAppearanceStyle
    }

    const defaultLayoutStyle: Partial<CSSStyleDeclaration> = {
      height: '100%',
      left: '0',
      position: 'fixed',
      top: '0',
      width: '100%',
      zIndex: '1',
    }
    merge(defaultLayoutStyle, defaultAppearanceStyle, style)
    return defaultLayoutStyle
  }

  private readonly cachedFields = new Set<keyof EmulatorOptions['cache']>()

  private nostalgistOptions: NostalgistOptions | undefined

  private constructor(options: NostalgistOptions) {
    this.nostalgistOptions = options
    if (options.volume !== undefined) {
      volumeToDecibels(options.volume)
    }

    this.emscriptenModule = options.emscriptenModule ?? {}
    this.cheats = (options.cheats ?? []).map((cheat) => normalizeCheat(cheat))
    this.onLog = options.onLog
    this.respondToGlobalEvents = options.respondToGlobalEvents ?? true
    this.signal = options.signal
    this.size = options.size ?? 'auto'
    this.sramType = options.sramType ?? 'srm'

    // oxlint-disable-next-line typescript/no-deprecated
    this.waitForInteraction = options.waitForInteraction
    this.element = this.getElement()

    if (typeof options.cache === 'boolean') {
      for (const key in this.cache) {
        this.cache[key as keyof typeof this.cache] = options.cache
      }
    } else {
      Object.assign(this.cache, options.cache)
    }
  }

  static async create(options: NostalgistOptions) {
    const emulatorOptions = new EmulatorOptions(options)
    await emulatorOptions.load()
    return emulatorOptions
  }

  static resetCacheStore() {
    Object.assign(EmulatorOptions.cacheStorage, getCacheStore())
  }

  async load() {
    await Promise.all(this.loadFromCache())
    this.saveToCache()
  }

  getOptions() {
    if (!this.nostalgistOptions) {
      throw new Error('the emulator has exited')
    }
    return this.nostalgistOptions
  }

  loadFromCache() {
    const options = this.getOptions()
    const loadPromises: Promise<void>[] = []
    const loadMethodMap = {
      bios: this.updateBios,
      core: this.updateCore,
      rom: this.updateRom,
      shader: this.updateShader,
      sram: this.updateSRAM,
      state: this.updateState,
    }
    for (const key in this.cache) {
      const field = key as keyof typeof this.cache
      if (this.cache[field]) {
        const cache = EmulatorOptions.cacheStorage[field]
        const cacheKey: any = options[field]
        if (isValidCacheKey(cacheKey)) {
          const cacheValue = cache.get(cacheKey)
          if (cacheValue) {
            this[field] = cacheValue as any
            continue
          }
        }
      }
      const method = loadMethodMap[field]
      const promise = method.call(this)
      loadPromises.push(promise)
    }
    return loadPromises
  }

  saveToCache() {
    const options = this.getOptions()
    for (const key in this.cache) {
      const field = key as keyof typeof this.cache
      if (this.cache[field]) {
        const cache = EmulatorOptions.cacheStorage[field]
        const cacheKey: any = options[field]
        const cacheValue = this[field]
        if (isValidCacheKey(cacheKey) && cacheValue) {
          const writableCache: Map<unknown, EmulatorOptions[typeof field]> = cache
          writableCache.set(cacheKey, cacheValue)
          this.cachedFields.add(field)
        }
      }
    }
  }

  release() {
    const { bios, core, rom, shader, sram, state } = this
    const files = { bios, core: [core.js, core.wasm], rom, shader, sram: [sram], state: [state] }
    for (const field of Object.keys(files) as (keyof typeof files)[]) {
      if (!this.cachedFields.has(field)) {
        for (const file of files[field]) {
          file?.release()
        }
      }
    }
    this.bios = []
    this.core = { name: core.name }
    this.rom = []
    this.shader = []
    this.sram = undefined
    this.state = undefined
    this.multiDiscRom = undefined
    this.emscriptenModule = {}
    this.onLog = undefined
    this.signal = undefined
    this.waitForInteraction = undefined
    this.nostalgistOptions = undefined
  }

  async updateSRAM() {
    const { sram } = this.getOptions()
    if (sram) {
      this.sram = await ResolvableFile.create(sram)
    }
  }

  async updateState() {
    const { state } = this.getOptions()
    if (state) {
      this.state = await ResolvableFile.create(state)
    }
  }

  private getElement() {
    if (typeof document !== 'object') {
      throw new TypeError('document must be an object')
    }
    let { element } = this.getOptions()
    if (typeof element === 'string' && element) {
      const canvas = document.body.querySelector(element)
      if (!canvas) {
        throw new Error(`can not find element "${element}"`)
      }
      if (!(canvas instanceof HTMLCanvasElement)) {
        throw new TypeError(`element "${element}" is not a canvas element`)
      }
      element = canvas
    }
    if (!element) {
      element = document.createElement('canvas')
    }

    if (element instanceof HTMLCanvasElement) {
      element.id = 'canvas'
      return element
    }

    throw new TypeError('invalid element')
  }

  private async updateBios() {
    const nostalgistOptions = this.getOptions()
    const { resolveBios } = nostalgistOptions
    let { bios } = nostalgistOptions
    if (!bios) {
      return
    }
    bios = await getResult(bios)
    if (!bios) {
      return
    }

    const biosFiles = Array.isArray(bios) ? bios : [bios]
    const { signal } = this
    this.bios = await Promise.all(
      biosFiles.map((raw) =>
        ResolvableFile.create(
          typeof raw === 'string'
            ? { raw, signal, urlResolver: () => resolveBios(raw, nostalgistOptions) }
            : { raw, signal },
        ),
      ),
    )
  }

  private async updateCore() {
    const nostalgistOptions = this.getOptions()
    const { signal } = this
    const { core, resolveCoreJs, resolveCoreWasm } = nostalgistOptions

    if (typeof core === 'object' && 'js' in core && 'name' in core && 'wasm' in core) {
      const [js, wasm] = await Promise.all([ResolvableFile.create(core.js), ResolvableFile.create(core.wasm)])
      this.core = { js, name: core.name, wasm }
      return
    }

    const [coreResolvable, coreWasmResolvable] = await Promise.all(
      [resolveCoreJs, resolveCoreWasm].map((resolver) =>
        ResolvableFile.create({
          raw: core,
          signal,
          urlResolver: () => resolver(core, nostalgistOptions),
        }),
      ),
    )

    const name = typeof core === 'string' ? core : coreResolvable.name

    this.core = { js: coreResolvable, name, wasm: coreWasmResolvable }
  }

  private async updateRom() {
    let { rom } = this.getOptions()
    if (!rom) {
      return
    }
    rom = await getResult(rom)
    if (!rom) {
      return
    }

    const romFiles = Array.isArray(rom) ? rom : [rom]

    const firstFile = await this.createResolvableFile(romFiles[0])
    this.multiDisc = firstFile.name.endsWith('.m3u')

    this.rom = [firstFile]

    if (this.multiDisc) {
      this.rom.push(await this.createResolvableFile(romFiles[1]))

      this.multiDiscRom = new Map()
      for (const [index, file] of romFiles.slice(2).entries()) {
        this.multiDiscRom?.set(index + 2, file)
      }

      return
    }

    this.rom.push(...(await Promise.all(romFiles.slice(1).map((file) => this.createResolvableFile(file)))))
  }

  async createResolvableFile(file: ResolvableFileInput): Promise<ResolvableFile> {
    const nostalgistOptions = this.getOptions()
    const { resolveRom } = nostalgistOptions
    const rom = await ResolvableFile.create(
      typeof file === 'string'
        ? { raw: file, signal: this.signal, urlResolver: () => resolveRom(file, nostalgistOptions) }
        : { raw: file, signal: this.signal },
    )

    rom.name ||= generateValidFileName()

    return rom
  }

  private async updateShader() {
    const nostalgistOptions = this.getOptions()
    const { resolveShader } = nostalgistOptions
    let { shader } = nostalgistOptions
    if (!shader) {
      return
    }
    shader = await getResult(shader)
    if (!shader) {
      return
    }

    let rawShaderFile = await resolveShader(shader, nostalgistOptions)
    if (!rawShaderFile) {
      return
    }
    rawShaderFile = await getResult(rawShaderFile)
    if (!rawShaderFile) {
      return
    }

    const rawShaderFiles = Array.isArray(rawShaderFile) ? rawShaderFile : [rawShaderFile]
    this.shader = await Promise.all(
      rawShaderFiles.map((rawShaderFile) => ResolvableFile.create({ raw: rawShaderFile, signal: this.signal })),
    )
  }
}
