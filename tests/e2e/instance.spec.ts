import { expect, test } from '@playwright/test'
import type { Nostalgist } from '../../src/index.ts'
import { getAmplitude, launchWithTone } from './audio.ts'

type NostalgistBrowser = typeof globalThis & { Nostalgist: typeof Nostalgist }

test.describe('instance methods', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?e2e')
    await page.waitForFunction(() => Boolean((globalThis as NostalgistBrowser).Nostalgist))
  })

  test('processes commands queued before start', async ({ page }) => {
    const prepare = page.getByRole('button', { exact: true, name: 'prepareNes' })
    await prepare.click()
    await expect(prepare).toBeEnabled({ timeout: 15_000 })

    const [reply] = await Promise.all([
      page.waitForEvent('console', (message) => message.text().startsWith('RetroArch version ')),
      (async () => {
        await page.getByRole('button', { exact: true, name: 'getCommandReply' }).click()
        await page.getByRole('button', { exact: true, name: 'start' }).click()
      })(),
    ])
    expect(reply.text()).toMatch(/^RetroArch version \d+\.\d+\.\d+$/u)
  })

  test('save state', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await page.getByText('saveState', { exact: true }).click()
    const event = await page.waitForEvent('console', (consoleMessage) => consoleMessage.type() === 'info')
    const [message] = event.args()
    expect(message.toString()).toBe('{state: Blob, thumbnail: Blob}')
  })

  test('load state', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('gbc', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await expect(canvas).toHaveScreenshot('load-state-pristine.png')

    await canvas.press('Enter', { delay: 500 })
    await expect(canvas).toHaveScreenshot('load-state-touched.png')

    await page.getByText('saveState', { exact: true }).click()
    await page.waitForEvent('console', (consoleMessage) => consoleMessage.type() === 'info')

    await page.getByText('restart', { exact: true }).click()
    await expect(canvas).toHaveScreenshot('load-state-pristine.png')

    await page.getByText('loadState', { exact: true }).click()
    await page.waitForTimeout(1000) // loading state can be slow
    await expect(canvas).toHaveScreenshot('load-state-touched.png')
  })

  test('restart', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)

    await expect(canvas).toHaveScreenshot('restart-pristine.png')

    await canvas.press('Enter', { delay: 1000 })
    await expect(canvas).not.toHaveScreenshot('restart-pristine.png')

    await page.getByText('restart', { exact: true }).click()

    await page.waitForTimeout(1000)
    await expect(canvas).toHaveScreenshot('restart-pristine.png')
  })

  test('pause and resume', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await canvas.press('Enter', { delay: 800 })

    await page.getByText('pause', { exact: true }).click()
    await expect(canvas).toHaveScreenshot('pause-and-resume.png')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('pause-and-resume.png')

    await page.getByText('resume', { exact: true }).click()
    await page.waitForTimeout(2000)
    await expect(canvas).not.toHaveScreenshot('pause-and-resume.png', { maxDiffPixels: 100 })
  })

  test('press', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await expect(canvas).toHaveScreenshot('press-pristine.png')

    // show the game info
    await page.getByText('pressA', { exact: true }).click()
    await page.waitForTimeout(300)
    await expect(canvas).toHaveScreenshot('press-a.png')

    // hide the game info
    await page.getByText('pressA', { exact: true }).click()
    await page.waitForTimeout(300)
    await expect(canvas).toHaveScreenshot('press-pristine.png')

    // enter the game
    await page.getByText('pressStart', { exact: true }).click()
    await page.waitForTimeout(300)
    await expect(canvas).toHaveScreenshot('press-start.png')
  })

  test('screenshot', async ({ page }) => {
    const canvas = page.locator('#canvas')
    const screenshot = page.locator('#screenshot')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await page.getByText('screenshot', { exact: true }).click()
    await expect(screenshot).toHaveScreenshot('screenshot.png')
  })

  test('exit', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toBeAttached()

    await page.getByText('exit', { exact: true }).click()
    await expect(canvas).not.toBeAttached()
  })

  test('exit without removing the canvas', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))
    const result = await page.evaluate(async () => {
      const { Nostalgist } = globalThis as NostalgistBrowser
      const signal = new AbortController()
      const canvas = document.createElement('canvas')
      const nativeGetContext = canvas.getContext.bind(canvas)
      function getContext(...args: Parameters<typeof nativeGetContext>) {
        const context = nativeGetContext(...args)
        if (context) {
          Object.assign(context, { hostBeforeLaunch: true })
        }
        return context
      }
      Object.defineProperty(canvas, 'getContext', { configurable: true, value: getContext })
      const originalAdd = document.addEventListener
      const beforeLaunchAdd = originalAdd.bind(document)
      Object.defineProperty(document, 'addEventListener', { configurable: true, value: beforeLaunchAdd })
      let calls = 0
      function listener(event: Event) {
        if (event.target === event.currentTarget) {
          calls += 1
        }
      }
      const targets = [globalThis, document, canvas]
      const nostalgist = await Nostalgist.nes({
        beforeLaunch(instance) {
          const module = instance.getEmscriptenModule()
          const { callMain } = module
          module.callMain = (args) => {
            for (const target of targets) {
              const options = { capture: true }
              target.addEventListener('test-exit-capture', listener, options)
              options.capture = false
            }
            callMain(args)
          }
        },
        element: canvas,
        rom: 'pong1k.nes',
        signal: signal.signal,
      })
      const emscripten = nostalgist.getEmscripten()
      const context: object = emscripten.Module.ctx
      const { freeAudio } = emscripten
      let audioCleanupCalls = 0
      emscripten.freeAudio = () => {
        audioCleanupCalls += 1
        freeAudio()
      }
      const previousAddRestored = document.addEventListener === beforeLaunchAdd
      const afterLaunchAdd = originalAdd.bind(document)
      Object.defineProperty(document, 'addEventListener', { configurable: true, value: afterLaunchAdd })
      Object.assign(context, { disjointTimerQueryExt: 'host replacement', hostAfterLaunch: true })
      const coreInitializedContext = Object.hasOwn(context, 'multiDrawWebgl')
      for (const target of targets) {
        target.dispatchEvent(new Event('test-exit-capture'))
      }
      const callsBeforeExit = calls

      nostalgist.exit({ removeCanvas: false })
      nostalgist.exit()
      signal.abort()
      for (const target of targets) {
        target.dispatchEvent(new Event('test-exit-capture'))
      }

      return {
        audioCleanupCalls,
        callsAfterExit: calls,
        callsBeforeExit,
        canvasPreserved: nostalgist.getCanvas() === canvas && canvas.isConnected,
        canvasPropertyRestored:
          canvas.getContext === getContext && !Object.getOwnPropertyDescriptor(canvas, 'getContext')?.writable,
        coreContextPropertiesRemoved:
          !Object.hasOwn(context, 'multiDrawWebgl') && !Object.hasOwn(canvas, 'GLctxObject'),
        coreInitializedContext,
        hostContextProperties: ['hostBeforeLaunch', 'hostAfterLaunch', 'disjointTimerQueryExt'].map((key) =>
          Reflect.get(context, key),
        ),
        hostDocumentOverridePreserved: document.addEventListener === afterLaunchAdd,
        previousAddRestored,
        status: nostalgist.getStatus(),
        styleOverrideRemoved: !Object.hasOwn(canvas.style, 'removeProperty'),
      }
    })
    expect(result).toEqual({
      audioCleanupCalls: 1,
      callsAfterExit: 3,
      callsBeforeExit: 3,
      canvasPreserved: true,
      canvasPropertyRestored: true,
      coreContextPropertiesRemoved: true,
      coreInitializedContext: true,
      hostContextProperties: [true, true, 'host replacement'],
      hostDocumentOverridePreserved: true,
      previousAddRestored: true,
      status: 'terminated',
      styleOverrideRemoved: true,
    })
    expect(pageErrors).toEqual([])
  })

  test('exit keeps large cached ROM bytes isolated from MEMFS writes', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { Nostalgist } = globalThis as NostalgistBrowser
      const bytes = new Uint8Array(1024 * 1024)
      bytes[0] = 42
      const rom = { fileContent: bytes, fileName: 'large.nes' }
      const options = { cache: { core: true, rom: true }, core: 'fceumm', rom }
      const first = await Nostalgist.prepare(options)
      const cachedRom = first.getEmulatorOptions().rom[0]
      const path = '/home/web_user/retroarch/userdata/content/large.nes'
      const fs = first.getEmscriptenFS()
      const stream = fs.open(path, 'r+')
      fs.write(stream, Uint8Array.of(99), 0, 1, 0)
      fs.close(stream)
      const writtenByte = fs.readFile(path)[0]
      first.exit()

      const second = await Nostalgist.prepare(options)
      const reusedRom = second.getEmulatorOptions().rom[0] === cachedRom
      const nextByte = second.getEmscriptenFS().readFile(path)[0]
      second.exit()
      return { inputByte: bytes[0], nextByte, reusedRom, writtenByte }
    })
    expect(result).toEqual({ inputByte: 42, nextByte: 42, reusedRom: true, writtenByte: 99 })
  })

  test('exit cleans up when core startup throws', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { Nostalgist } = globalThis as NostalgistBrowser
      const { addEventListener } = document
      const hostAdd = addEventListener.bind(document)
      let calls = 0
      const nostalgist = await Nostalgist.prepare({
        beforeLaunch(instance) {
          instance.getEmscriptenModule().callMain = () => {
            document.addEventListener('test-exit-interrupted', () => (calls += 1), true)
            document.addEventListener = hostAdd
            throw new Error('interrupted startup')
          }
        },
        core: 'fceumm',
        rom: 'pong1k.nes',
      })
      const canvas = nostalgist.getCanvas()
      const error = await nostalgist.start().catch((error_: unknown) => (error_ as Error).message)
      document.dispatchEvent(new Event('test-exit-interrupted'))
      return {
        calls,
        canvasAttached: canvas.isConnected,
        canvasOverridesRemoved: !Object.hasOwn(canvas, 'getContext') && !Object.hasOwn(canvas, 'addEventListener'),
        error,
        hostAddPreserved: document.addEventListener === hostAdd,
        status: nostalgist.getStatus(),
      }
    })
    expect(result).toEqual({
      calls: 0,
      canvasAttached: false,
      canvasOverridesRemoved: true,
      error: 'interrupted startup',
      hostAddPreserved: true,
      status: 'terminated',
    })
  })

  test('exit releases the inputs and runtime from a retained prepared emulator', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { Nostalgist } = globalThis as NostalgistBrowser
      const rom = { fileContent: new Uint8Array(1024 * 1024), fileName: 'game.nes' }
      const bios = { fileContent: new Uint8Array(1024 * 1024), fileName: 'bios.bin' }
      const nostalgist = await Nostalgist.prepare({
        bios,
        cache: { bios: true },
        core: 'fceumm',
        resolveShader: () => ({ fileContent: 'shaders = 0', fileName: 'test.glslp' }),
        rom,
        shader: 'test',
      })
      const canvas = nostalgist.getCanvas()
      const options = nostalgist.getEmulatorOptions()
      const files = [options.core.js, options.core.wasm, ...options.rom, ...options.shader]
      const biosFile = options.bios[0]
      nostalgist.exit({ removeCanvas: false })
      const releasedMessages = new Set(['the emulator has exited', 'blob is not available'])
      function isReleased(getResource: () => unknown) {
        try {
          getResource()
          return false
        } catch (error) {
          return error instanceof Error && releasedMessages.has(error.message)
        }
      }
      const biosBytes = await biosFile.getUint8Array()
      return {
        cachedBiosBytes: biosBytes.length,
        canvasAvailable: nostalgist.getCanvas() === canvas,
        filesReleased: files.every((file) => file && isReleased(() => file.getBlob())),
        fileSystemReleased: Reflect.get(nostalgist.getEmulator(), 'fileSystem') === undefined,
        optionsReleased:
          isReleased(() => nostalgist.getOptions()) && options.rom.length === 0 && options.bios.length === 0,
        runtimeReleased: [
          () => nostalgist.getEmscripten(),
          () => nostalgist.getEmscriptenAL(),
          () => nostalgist.getEmscriptenFS(),
          () => nostalgist.getEmscriptenModule(),
        ].every((getResource) => isReleased(getResource)),
        status: nostalgist.getStatus(),
      }
    })
    expect(result).toEqual({
      cachedBiosBytes: 1024 * 1024,
      canvasAvailable: true,
      filesReleased: true,
      fileSystemReleased: true,
      optionsReleased: true,
      runtimeReleased: true,
      status: 'terminated',
    })
  })

  test('save sram', async ({ page }) => {
    const canvas = page.locator('#canvas')

    async function pressAndWait(key: string, wait = 500) {
      await page.keyboard.press(key, { delay: 100 })
      await page.waitForTimeout(wait)
    }

    await page.getByText('launchROMSupportsSRAM', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)

    // create a new in-game save
    await pressAndWait('Enter')
    await pressAndWait('Enter')
    await pressAndWait('x')
    await pressAndWait('x')
    await pressAndWait('ShiftRight')
    await pressAndWait('ShiftRight')
    await pressAndWait('ShiftRight')
    await pressAndWait('Enter')

    await expect(canvas).toHaveScreenshot('save-sram.png')

    // export the in-game save file and exit
    await page.getByText('saveSRAM', { exact: true }).click()
    await page.waitForTimeout(500)
    await page.getByText('exit', { exact: true }).click()
    await page.waitForTimeout(500)
    await expect(canvas).not.toBeAttached()

    // launch the rom with the in-game save
    await page.getByText('launchSavedSRAM', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)

    await pressAndWait('Enter', 1000)
    await expect(canvas).toHaveScreenshot('save-sram.png')
  })

  test('set volume', async ({ page }) => {
    await launchWithTone(page)
    await expect.poll(() => getAmplitude(page)).toBeGreaterThan(0.01)
    const fullAmplitude = await getAmplitude(page)

    await page.getByText('setVolume0.5', { exact: true }).click()
    await expect.poll(async () => (await getAmplitude(page)) / fullAmplitude).toBeGreaterThan(0.45)
    await expect.poll(async () => (await getAmplitude(page)) / fullAmplitude).toBeLessThan(0.55)

    await page.getByText('setVolume0', { exact: true }).click()
    await expect.poll(() => getAmplitude(page)).toBe(0)

    await page.getByText('setVolume1', { exact: true }).click()
    await expect.poll(() => getAmplitude(page)).toBeGreaterThan(0.01)

    await page.getByText('exit', { exact: true }).click()
  })

  test('get status', async ({ page }) => {
    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    for (const button of ['', 'pause', 'pause', 'resume', 'exit']) {
      if (button) {
        await page.getByText(button, { exact: true }).click()
      }
      await page.getByText('printStatus', { exact: true }).click()
      const msg = await page.waitForEvent('console')
      expect(msg.text()).toBe(
        {
          '': 'running',
          exit: 'terminated',
          pause: 'paused',
          resume: 'running',
        }[button],
      )
    }
  })
})
