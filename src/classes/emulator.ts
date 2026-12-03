import { coreInfoMap } from '../constants/core-info.ts'
import { applyCheats, normalizeCheat, resolveCheatTargets, supportsCheats } from '../libs/cheats.ts'
import { getEmscriptenModuleOverrides } from '../libs/emscripten.ts'
import { importCoreJsAsESM, recordCanvasChanges } from '../libs/emulator-utils.ts'
import { GlobalEventListeners } from '../libs/global-event-listeners.ts'
import { updateKeyboardEventHandlers } from '../libs/keyboard-events.ts'
import { retroarchKeyToKeyboardCode } from '../libs/keyboard.ts'
import { installSetImmediatePolyfill } from '../libs/set-immediate-polyfill.ts'
import { checkIsAborted, delay, overrideProperty, padZero, updateStyle } from '../libs/utils.ts'
import { vendors } from '../libs/vendors.ts'
import { volumeToDecibels } from '../libs/volume.ts'
import type { NostalgistCheatInput, NostalgistCheatTarget } from '../types/nostalgist-options.ts'
import type { RetroArchCommand } from '../types/retroarch-command.ts'
import type { RetroArchEmscriptenModule } from '../types/retroarch-emscripten'
import { EmulatorFileSystem } from './emulator-file-system.ts'
import type { EmulatorOptions } from './emulator-options'
import type { ResolvableFile } from './resolvable-file.ts'

const { ini, path } = vendors

type GameStatus = 'initial' | 'paused' | 'running' | 'terminated'
type EmulatorEvent = 'beforeLaunch' | 'onLaunch'

interface EmulatorEmscripten {
  AL: any
  Browser: any
  exit: (code: number) => void
  freeAudio: (() => void) | null
  freeBrowser: (() => void) | null
  JSEvents: any
  Module: RetroArchEmscriptenModule
}

export class Emulator {
  private blobUrlJs: string | undefined
  private blobUrlWasm: string | undefined

  private cachedKeyboardCodes: Map<string, string> | null = null
  private cachedRetroarchConfigMtime = 0
  private canvasInitialSize = { height: 0, width: 0 }
  private emscripten: EmulatorEmscripten | undefined
  private readonly eventListeners: Record<EmulatorEvent, ((...args: unknown[]) => unknown)[]> = {
    beforeLaunch: [],
    onLaunch: [],
  }
  private fileSystem: EmulatorFileSystem | undefined
  private gameStatus: GameStatus = 'initial'
  private readonly globalEventListeners = new GlobalEventListeners()
  private readonly restoreBrowserProperties: (() => void)[] = []
  private removeAbortListener?: () => void
  private releaseSetImmediate?: () => void
  private deferTeardown?: (statusCode: number) => void
  private mainInvoked = false

  private readonly options: EmulatorOptions
  private pausedBeforeLaunch = false
  private queuedBeforeLaunch = false
  private commandReplyState: 'idle' | 'pending' | 'timedOut' = 'idle'

  private get coreFullName() {
    const { core } = this.options
    const coreFullName = coreInfoMap[core.name]?.corename || core.name
    if (!coreFullName) {
      throw new Error(`invalid core name: ${core.name}`)
    }
    return coreFullName
  }

  private get enabledCheats() {
    return this.options.cheats.filter(({ enabled }) => enabled)
  }

  private get fs() {
    if (!this.fileSystem) {
      throw new Error('fileSystem is not ready')
    }
    return this.fileSystem
  }

  private get romBaseName() {
    const {
      rom: [{ baseName }],
    } = this.options
    return baseName
  }

  private get sramFileDirectory() {
    return path.join(EmulatorFileSystem.userdataDirectory, 'saves', this.coreFullName)
  }

  private get sramFilePath() {
    return path.join(this.sramFileDirectory, `${this.romBaseName}.${this.sramFileType}`)
  }

  private get sramFileType() {
    return this.options.sramType
  }

  private get stateFileDirectory() {
    return path.join(EmulatorFileSystem.userdataDirectory, 'states', this.coreFullName)
  }

  private get stateFilePath() {
    return path.join(this.stateFileDirectory, `${this.romBaseName}.state`)
  }

  private get stateThumbnailFilePath() {
    return `${this.stateFilePath}.png`
  }

  constructor(options: EmulatorOptions) {
    this.options = options
  }

  addCheat(cheat: NostalgistCheatInput) {
    this.options.cheats.push(normalizeCheat(cheat))
    return this.syncCheats()
  }

  callCommand(command: string) {
    const { Module } = this.getEmscripten()
    const fn = Module[command]
    if (typeof fn !== 'function') {
      throw new TypeError(`this RetroArch build does not support "${command}", RetroArch v1.21.0 or later is required`)
    }
    fn()
  }

  clearCheats() {
    return this.setCheats([])
  }

  disableCheat(target: NostalgistCheatTarget) {
    return this.setCheatsEnabled(target, false)
  }

  enableCheat(target: NostalgistCheatTarget) {
    return this.setCheatsEnabled(target, true)
  }

  exit(statusCode = 0) {
    if (this.gameStatus === 'terminated') {
      return false
    }
    this.gameStatus = 'terminated'
    if (this.deferTeardown) {
      this.deferTeardown(statusCode)
    } else {
      this.teardown(statusCode)
    }
    return true
  }

  getCheats() {
    return this.options.cheats.map((cheat) => ({ ...cheat }))
  }

  getEmscripten() {
    if (!this.emscripten) {
      throw new Error(this.gameStatus === 'terminated' ? 'the emulator has exited' : 'emulator is not ready')
    }
    return this.emscripten
  }

  getOptions() {
    return this.options
  }

  getStatus() {
    if (this.gameStatus === 'initial' && this.pausedBeforeLaunch) {
      return 'paused'
    }
    return this.gameStatus
  }

  async launch() {
    this.getEmscripten()
    const { element, respondToGlobalEvents, signal, style, waitForInteraction } = this.options
    const appendCanvas = !element.isConnected
    const activeElement = respondToGlobalEvents ? undefined : document.activeElement
    const handleFailure = () => {
      this.exit()
      if (appendCanvas) {
        element.remove()
      }
    }
    function onAbort() {
      handleFailure()
      if (activeElement instanceof HTMLElement) {
        activeElement.focus()
      }
    }

    try {
      checkIsAborted(signal)
      updateStyle(element, style)
      const canvasStyle = element.style
      // GLFW removes the canvas dimensions when it exits.
      const removeProperty = canvasStyle.removeProperty.bind(canvasStyle)
      const restore = overrideProperty(canvasStyle, 'removeProperty', (property: string) =>
        property === 'width' || property === 'height' ? canvasStyle[property] : removeProperty(property),
      )
      if (restore) {
        this.restoreBrowserProperties.push(restore)
      }

      if (appendCanvas) {
        document.body.append(element)
      }
      this.canvasInitialSize = this.getElementSize()

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true })
        this.removeAbortListener = () => signal.removeEventListener('abort', onAbort)
      }
      if (!respondToGlobalEvents) {
        if (!element.tabIndex || element.tabIndex === -1) {
          element.tabIndex = 0
        }
        element.focus()
      }

      await this.runEventListeners('beforeLaunch')
      checkIsAborted(signal)
    } catch (error) {
      handleFailure()
      throw error
    }

    const start = async () => {
      if (this.getStatus() === 'terminated') {
        return
      }
      try {
        this.runMain()
        checkIsAborted(signal)
        if (this.getStatus() !== 'terminated') {
          await this.runEventListeners('onLaunch')
        }
      } catch (error) {
        handleFailure()
        throw error
      }
    }

    if (waitForInteraction) {
      try {
        waitForInteraction({ done: start })
      } catch (error) {
        handleFailure()
        throw error
      }
    } else {
      await start()
    }
  }

  async loadState(state: ResolvableFile) {
    this.clearStateFile()
    await this.fs.writeFile(this.stateFilePath, state)
    await this.fs.waitForFile(this.stateFilePath)
    this.callCommand('_cmd_load_state')
  }

  on(event: EmulatorEvent, callback: (...args: unknown[]) => unknown) {
    this.eventListeners[event].push(callback)
    return this
  }

  pause() {
    if (this.gameStatus === 'initial') {
      this.pausedBeforeLaunch = true
      return
    }
    if (this.gameStatus === 'terminated') {
      return
    }
    this.callCommand('_cmd_pause')
    this.gameStatus = 'paused'
  }

  async press(button: string, player = 1, time = 100) {
    const code = this.getKeyboardCode(button, player)
    if (code) {
      await this.keyboardPress(code, time)
    }
  }

  pressDown(button: string, player = 1) {
    const code = this.getKeyboardCode(button, player)
    if (code) {
      this.keyboardDown(code)
    }
  }

  pressUp(button: string, player = 1) {
    const code = this.getKeyboardCode(button, player)
    if (code) {
      this.keyboardUp(code)
    }
  }

  resize({ height, width }: { height: number; width: number }) {
    const { Module } = this.getEmscripten()
    if (typeof width === 'number' && typeof height === 'number') {
      try {
        Module.setCanvasSize(width, height)
      } catch (error) {
        if (error instanceof DOMException) {
          Module.canvas.setAttribute('width', width.toString())
          Module.canvas.setAttribute('height', height.toString())
        } else {
          throw error
        }
      }
    }
  }

  restart() {
    this.callCommand('_cmd_reset')
    this.resume()
  }

  resume() {
    if (this.gameStatus === 'initial' || this.gameStatus === 'terminated') {
      return
    }
    this.callCommand('_cmd_unpause')
    this.gameStatus = 'running'
  }

  async saveSRAM() {
    this.fs.unlink(this.sramFilePath)
    this.callCommand('_cmd_savefiles')
    const buffer = await this.fs.waitForFile(this.sramFilePath)
    const blob = new Blob([buffer], { type: 'application/octet-stream' })
    return blob
  }

  async saveState() {
    this.clearStateFile()
    this.callCommand('_cmd_save_state')
    const savestateThumbnailEnable = this.options.retroarchConfig.savestate_thumbnail_enable
    let stateBuffer: ArrayBufferView<ArrayBuffer>
    let stateThumbnailBuffer: ArrayBufferView<ArrayBuffer> | undefined
    if (savestateThumbnailEnable) {
      ;[stateBuffer, stateThumbnailBuffer] = await Promise.all([
        this.fs.waitForFile(this.stateFilePath),
        this.fs.waitForFile(this.stateThumbnailFilePath),
      ])
    } else {
      stateBuffer = await this.fs.waitForFile(this.stateFilePath)
    }
    this.clearStateFile()

    const state = new Blob([stateBuffer], { type: 'application/octet-stream' })
    const thumbnail = stateThumbnailBuffer ? new Blob([stateThumbnailBuffer], { type: 'image/png' }) : undefined
    const { multiDiscIndex } = this.options
    return { state, thumbnail, ...(multiDiscIndex !== undefined && { multiDiscIndex }) }
  }

  async screenshot() {
    this.callCommand('_cmd_take_screenshot')
    const screenshotFileName = this.guessScreenshotFileName()
    const screenshotPath = path.join(EmulatorFileSystem.screenshotsDirectory, screenshotFileName)
    const buffer = await this.fs.waitForFile(screenshotPath)
    this.fs.unlink(screenshotPath)
    return new Blob([buffer], { type: 'image/png' })
  }

  sendCommand(command: RetroArchCommand, options: { expectReply: true }): Promise<string>
  sendCommand(command: RetroArchCommand, options?: { expectReply?: false }): void
  sendCommand(command: RetroArchCommand, options?: { expectReply?: boolean }): Promise<string> | undefined
  sendCommand(command: RetroArchCommand, options?: { expectReply?: boolean }) {
    if (options?.expectReply) {
      return this.sendCommandWithReply(command)
    }
    const { Module } = this.getEmscripten()
    if (typeof Module.EmscriptenSendCommand !== 'function') {
      throw new TypeError('this RetroArch build is too old, RetroArch v1.21.0 or later is required')
    }
    Module.EmscriptenSendCommand(command)
    this.queuedBeforeLaunch ||= this.gameStatus === 'initial'
  }

  setVolume(volume: number) {
    const decibels = volumeToDecibels(volume)
    const { Module } = this.getEmscripten()
    const { _cmd_set_volume: setVolume } = Module
    if (typeof setVolume !== 'function') {
      throw new TypeError('this RetroArch build does not support setting volume')
    }
    setVolume(decibels)
  }

  setCheats(cheats: NostalgistCheatInput[]) {
    this.options.cheats = cheats.map((cheat) => normalizeCheat(cheat))
    return this.syncCheats()
  }

  async setup() {
    try {
      await this.setupEmscripten()
      await this.setupFileSystem()
    } catch (error) {
      this.exit()
      throw error
    }
  }

  async switchDisc(index: number) {
    const { multiDiscRom } = this.options

    if (!multiDiscRom) {
      return
    }

    let delta = this.options.multiDiscIndex ? index - this.options.multiDiscIndex : 0
    if (delta === 0) {
      return
    }

    const requestedRom = multiDiscRom.get(index)
    if (requestedRom) {
      const requestedResolvableFile = await this.options.createResolvableFile(requestedRom)

      if (!requestedResolvableFile) {
        return
      }

      await this.fs.writeFile(
        path.join(EmulatorFileSystem.contentDirectory, requestedResolvableFile.name),
        requestedResolvableFile,
      )

      multiDiscRom.delete(index)
    }

    this.sendCommand('DISK_EJECT_TOGGLE')

    while (delta !== 0) {
      if (delta > 0) {
        this.sendCommand('DISK_NEXT')
        delta -= 1
      } else {
        this.sendCommand('DISK_PREV')
        delta += 1
      }
    }

    this.sendCommand('DISK_EJECT_TOGGLE')
    this.options.multiDiscIndex = index
  }

  private clearStateFile() {
    try {
      this.fs.unlink(this.stateFilePath)
      this.fs.unlink(this.stateThumbnailFilePath)
    } catch {}
  }

  private fireKeyboardEvent(type: 'keydown' | 'keyup', code: string) {
    const { JSEvents } = this.getEmscripten()
    for (const { eventListenerFunc, eventTypeString } of JSEvents.eventHandlers) {
      if (eventTypeString === type) {
        try {
          eventListenerFunc({ code, target: this.options.element })
        } catch {}
      }
    }
  }

  private getCurrentRetroarchConfig() {
    const configContent = this.fs.readFile(EmulatorFileSystem.configPath)
    return ini.parse(configContent)
  }

  private getElementSize() {
    const { element, size } = this.options
    return !size || size === 'auto' ? { height: element.offsetHeight, width: element.offsetWidth } : size
  }

  private getKeyboardCode(button: string, player = 1) {
    // Check config file stats to see if it changed
    const stats = this.fs.stat(EmulatorFileSystem.configPath)
    const currentMtime = stats ? stats.mtime.getTime() : 0

    // Reload cache if mtime changed or cache doesn't exist
    if (!this.cachedKeyboardCodes || currentMtime > this.cachedRetroarchConfigMtime) {
      const config = this.getCurrentRetroarchConfig()
      this.cachedKeyboardCodes = new Map()
      this.cachedRetroarchConfigMtime = currentMtime

      for (const configKey in config) {
        if (configKey.startsWith('input_player')) {
          this.cachedKeyboardCodes.set(configKey, config[configKey])
        }
      }
    }

    const configName = `input_player${player}_${button}`
    return retroarchKeyToKeyboardCode(this.cachedKeyboardCodes.get(configName))
  }

  private guessScreenshotFileName() {
    const date = new Date()
    const year = date.getFullYear() % 1000
    const month = padZero(date.getMonth() + 1)
    const day = padZero(date.getDate())
    const hour = padZero(date.getHours())
    const minute = padZero(date.getMinutes())
    const second = padZero(date.getSeconds())
    const dateString = `${year}${month}${day}-${hour}${minute}${second}`
    const baseName = this.romBaseName
    return `${baseName}-${dateString}.png`
  }

  private keyboardDown(code: string) {
    this.fireKeyboardEvent('keydown', code)
  }

  private async keyboardPress(code: string, time = 100) {
    this.keyboardDown(code)
    await delay(time)
    this.keyboardUp(code)
  }

  private keyboardUp(code: string) {
    this.fireKeyboardEvent('keyup', code)
  }

  private postRun() {
    this.resize(this.canvasInitialSize)

    // tell retroarch that controllers are connected
    for (const gamepad of navigator.getGamepads?.() ?? []) {
      if (gamepad) {
        globalThis.dispatchEvent(new GamepadEvent('gamepadconnected', { gamepad }))
      }
    }

    updateKeyboardEventHandlers(this.getEmscripten().JSEvents, this.options)

    // cheats can only reach the core once it's running
    if (this.enabledCheats.length > 0) {
      this.syncCheats()
    }
  }

  private teardown(statusCode: number) {
    const { emscripten } = this
    // Forced exit skips RetroArch's own audio and browser cleanup.
    const freeRuntime = this.mainInvoked ? [emscripten?.freeAudio, emscripten?.freeBrowser] : []
    for (const cleanup of [
      () => emscripten?.exit?.(statusCode),
      ...freeRuntime,
      () => emscripten?.JSEvents?.removeAllEventListeners?.(),
      () => this.globalEventListeners.restore(),
      () => this.globalEventListeners.removeAll(),
      ...this.restoreBrowserProperties.splice(0).toReversed(),
      this.removeAbortListener,
      this.releaseSetImmediate,
    ]) {
      try {
        cleanup?.()
      } catch {}
    }
    for (const url of [this.blobUrlJs, this.blobUrlWasm]) {
      if (url !== undefined) {
        URL.revokeObjectURL(url)
      }
    }
    this.blobUrlJs = undefined
    this.blobUrlWasm = undefined
    this.removeAbortListener = undefined
    this.releaseSetImmediate = undefined
    this.emscripten = undefined
    this.fileSystem = undefined
    this.eventListeners.beforeLaunch.length = 0
    this.eventListeners.onLaunch.length = 0
    this.options.release?.()
  }

  private async runEventListeners(event: EmulatorEvent) {
    const { [event]: eventListeners } = this.eventListeners
    for (const eventListener of eventListeners) {
      await eventListener()
    }
  }

  private runMain() {
    checkIsAborted(this.options.signal)
    const { Module } = this.getEmscripten()
    const raArgs = Module.arguments || []
    const { element, rom } = this.options
    if (!Module.arguments && rom.length > 0) {
      const [{ name }] = rom
      raArgs.push(path.join(EmulatorFileSystem.contentDirectory, name))
    }

    raArgs.push('-c', EmulatorFileSystem.configPath)

    this.releaseSetImmediate ??= installSetImmediatePolyfill()

    if (this.options.multiDisc) {
      this.options.multiDiscIndex = 1
    }

    let exitCode: number | undefined
    this.deferTeardown = (statusCode) => {
      exitCode = statusCode
    }
    let finishCanvasRecording: (() => void) | undefined
    try {
      const canvas = Module.canvas ?? element
      this.globalEventListeners.record(...new Set([globalThis, document, element, canvas]))
      finishCanvasRecording = recordCanvasChanges(canvas, this.restoreBrowserProperties)
      this.mainInvoked = true
      Module.callMain(raArgs)
    } finally {
      this.deferTeardown = undefined
      this.globalEventListeners.restore()
      finishCanvasRecording?.()
      if (exitCode !== undefined) {
        this.teardown(exitCode)
      }
    }

    if (exitCode !== undefined) {
      return
    }
    this.gameStatus = 'running'
    if (this.queuedBeforeLaunch) {
      // The native queue flag is unavailable until RetroArch initializes. An empty command wakes the queue.
      this.sendCommand('')
      this.queuedBeforeLaunch = false
    }
    this.postRun()
  }

  private async sendCommandWithReply(command: RetroArchCommand) {
    if (command.includes('\n') || command.trim() === '') {
      throw new TypeError('expectReply requires a single command')
    }
    if (this.gameStatus === 'terminated') {
      throw new Error('the emulator has exited')
    }
    const { Module } = this.getEmscripten()
    if (typeof Module.EmscriptenReceiveCommandReply !== 'function') {
      throw new TypeError('this RetroArch build does not support command replies')
    }
    const receiveReply = Module.EmscriptenReceiveCommandReply.bind(Module)
    if (this.commandReplyState === 'pending') {
      throw new Error('a RetroArch command is already awaiting a reply')
    }
    if (this.commandReplyState === 'timedOut' && receiveReply() === undefined) {
      throw new Error('the timed-out RetroArch command has not replied yet')
    }

    this.commandReplyState = 'idle'
    this.sendCommand(command)
    this.commandReplyState = 'pending'
    const deadline = performance.now() + 1000
    try {
      while (performance.now() < deadline) {
        if (this.getStatus() === 'terminated') {
          throw new Error('the emulator exited while awaiting a command reply')
        }
        const reply = receiveReply()
        if (reply !== undefined) {
          this.commandReplyState = 'idle'
          return reply.replace(/\r?\n$/u, '')
        }
        await delay(16)
      }
      throw new Error('timed out waiting for a RetroArch command reply')
    } finally {
      if (this.commandReplyState === 'pending') {
        this.commandReplyState = 'timedOut'
      }
    }
  }

  private setCheatsEnabled(target: NostalgistCheatTarget, enabled: boolean) {
    const indexes = resolveCheatTargets(this.options.cheats, target)
    if (indexes.length === 0) {
      return false
    }
    for (const index of indexes) {
      this.options.cheats[index].enabled = enabled
    }
    return this.syncCheats()
  }

  private async setupEmscripten() {
    const { core, element, emscriptenModule, onLog } = this.options
    const { js, name, wasm } = core
    if (!js || !wasm) {
      throw new Error('core files are not ready')
    }
    const { locateFile } = emscriptenModule
    const blobJs = (() => {
      try {
        return js.getBlob()
      } catch {}
    })()
    const blobWasm = (() => {
      try {
        return wasm.getBlob()
      } catch {}
    })()
    if (blobJs !== undefined && this.blobUrlJs === undefined) {
      this.blobUrlJs = URL.createObjectURL(blobJs)
    }
    if (blobWasm !== undefined && this.blobUrlWasm === undefined) {
      this.blobUrlWasm = URL.createObjectURL(blobWasm)
    }
    const moduleOptions = {
      canvas: element,
      preRun: [],
      wasmBinary: await wasm.getArrayBuffer(),
      ...(blobJs === undefined ? {} : { mainScriptUrlOrBlob: blobJs }),
      ...emscriptenModule,

      locateFile: (url: string, scriptDirectory: string) => {
        if (this.blobUrlJs !== undefined && url === `${name}_libretro.js`) {
          return this.blobUrlJs
        }
        if (this.blobUrlWasm !== undefined && url === `${name}_libretro.wasm`) {
          return this.blobUrlWasm
        }
        if (typeof locateFile === 'function') {
          return locateFile(url, scriptDirectory)
        }
        return scriptDirectory + url
      },
    }
    const initialModule = getEmscriptenModuleOverrides(moduleOptions, { onLog })

    const { getEmscripten } = await importCoreJsAsESM({ js, name })
    checkIsAborted(this.options.signal)
    const emscripten = await getEmscripten({ Module: initialModule })
    const Module = (emscripten as EmulatorEmscripten).Module ?? emscripten
    this.emscripten = { ...(emscripten as EmulatorEmscripten), Module }
    checkIsAborted(this.options.signal)
    await Module.monitorRunDependencies()
    checkIsAborted(this.options.signal)
  }

  private async setupFileSystem() {
    const { Module } = this.getEmscripten()
    const { bios, rom, signal, sram, state } = this.options

    for (const { name } of bios) {
      if (!name) {
        throw new Error('file name is required for bios')
      }
    }

    const fileSystem = await EmulatorFileSystem.create({ emscriptenModule: Module, signal })
    this.fileSystem = fileSystem
    if (state) {
      this.fs.mkdirTree(this.stateFileDirectory)
    }
    if (sram) {
      this.fs.mkdirTree(this.sramFileDirectory)
    }

    const filePromises: Promise<void>[] = [
      ...rom.map((file) => this.fs.writeFile(path.join(EmulatorFileSystem.contentDirectory, file.name), file)),
      ...bios.map((file) => this.fs.writeFile(path.join(EmulatorFileSystem.systemDirectory, file.name), file)),
    ]
    if (state) {
      filePromises.push(this.fs.writeFile(`${this.stateFilePath}.auto`, state))
    }
    if (sram) {
      filePromises.push(this.fs.writeFile(this.sramFilePath, sram))
    }
    await Promise.all(filePromises)
    checkIsAborted(signal)

    await this.setupRaConfigFiles()
    checkIsAborted(this.options.signal)
  }

  private async setupRaConfigFiles() {
    await this.fs.writeIni(EmulatorFileSystem.configPath, this.options.retroarchConfig)
    await this.fs.writeIni(EmulatorFileSystem.coreConfigPath, this.options.retroarchCoreConfig)
    await this.fs.writeShaderFiles(this.options.shader)
  }

  private syncCheats() {
    const { Module } = this.getEmscripten()
    // cores built before RetroArch v1.21.0 do not expose the cheat functions at all
    if (!supportsCheats(Module)) {
      return false
    }
    // RetroArch is not ready to receive cheats until its main loop runs, and applying them any earlier
    // reaches a core that has not been initialized yet. `postRun` applies the stored list at that point.
    if (this.gameStatus === 'initial') {
      return true
    }
    applyCheats(Module, this.enabledCheats)
    return true
  }
}
