import { afterEach, beforeEach, describe, test, type TestContext } from 'node:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { ResolvableFile } from '../../src/classes/resolvable-file.ts'
import { Nostalgist } from '../../src/index.ts'
import type { NostalgistLogEvent } from '../../src/types/nostalgist-options.ts'

const testNesRomUrl =
  'https://buildbot.libretro.com/assets/cores/Nintendo%20-%20Nintendo%20Entertainment%20System/Super%20Tilt%20Bro%20%28USA%29.nes'

function resolveRom(rom: any) {
  return `https://buildbot.libretro.com/assets/cores/${encodeURIComponent('Nintendo - Nintendo Entertainment System')}/${encodeURIComponent(rom)}`
}

function resolveBios(bios: any) {
  return `https://buildbot.libretro.com/assets/system/${encodeURIComponent(bios)}`
}

const collectedLogs: NostalgistLogEvent[] = []

function onLog(event: NostalgistLogEvent) {
  collectedLogs.push(event)
}

GlobalRegistrator.register({ settings: { fetch: { disableSameOriginPolicy: true } } })

await describe('nostalgist', async () => {
  beforeEach(() => {
    Nostalgist.configure({
      resolveCoreJs(core) {
        return `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.0/retroarch/${core}_libretro.wasm`
      },
      resolveCoreWasm(core) {
        return `https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.0/retroarch/${core}_libretro.wasm`
      },
      setupEmulatorManually: true,
    })
  })

  afterEach(() => {
    Nostalgist.resetToDefault()
  })

  await test('startup volume overrides decibels only when specified', async (t: TestContext) => {
    for (const [volume, expected] of [
      [undefined, -12],
      [0, -Infinity],
      [0.5, 20 * Math.log10(0.5)],
      [1, 0],
    ]) {
      const nostalgist = await Nostalgist.nes({ retroarchConfig: { audio_volume: -12 }, rom: 'flappybird.nes', volume })
      t.assert.strictEqual(nostalgist.getEmulatorOptions().retroarchConfig.audio_volume, expected)
    }
  })

  await test('rejects invalid startup volume', async (t: TestContext) => {
    await t.assert.rejects(Nostalgist.nes({ rom: 'flappybird.nes', volume: 2 }), RangeError)
  })

  await test('Nostalgist.nes', async (t: TestContext) => {
    const nostalgist = await Nostalgist.nes('flappybird.nes')

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, 'fceumm')

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.strictEqual(emulatorOptions.rom[0].name, 'flappybird.nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.nes with custom resolveRom', async (t: TestContext) => {
    const nostalgist = await Nostalgist.nes({ resolveRom, rom: 'Super Tilt Bro (USA).nes' })
    const emulatorOptions = nostalgist.getEmulatorOptions()

    t.assert.strictEqual(emulatorOptions.core.name, 'fceumm')
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.configure with global custom resolveRom', async (t: TestContext) => {
    Nostalgist.configure({ resolveRom })

    const nostalgist = await Nostalgist.nes('Super Tilt Bro (USA).nes')

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.launch with custom core', async (t: TestContext) => {
    const nostalgist = await Nostalgist.launch({ core: 'nestopia', rom: testNesRomUrl })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, 'nestopia')

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.core.name, 'nestopia')
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.launch with custom size', async (t: TestContext) => {
    const nostalgist = await Nostalgist.launch({
      core: 'nestopia',
      rom: testNesRomUrl,
      size: {
        height: 100,
        width: 100,
      },
    })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, 'nestopia')

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.deepStrictEqual(emulatorOptions.size, { height: 100, width: 100 })
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.launch with custom emscripten core', async (t: TestContext) => {
    const core = {
      js: 'https://web.libretro.com/fceumm_libretro.js',
      name: 'fceumm',
      wasm: 'https://web.libretro.com/fceumm_libretro.wasm',
    }
    const nostalgist = await Nostalgist.launch({ core, rom: testNesRomUrl })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, core)

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.core.name, 'fceumm')
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.launch with custom rom and custom emscripten core', async (t: TestContext) => {
    const core = {
      js: 'https://web.libretro.com/fceumm_libretro.js',
      name: 'fceumm',
      wasm: 'https://web.libretro.com/fceumm_libretro.wasm',
    }
    const rom = 'Super Tilt Bro (USA).nes'

    const nostalgist = await Nostalgist.launch({ core, resolveRom, rom })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, core)

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.core.name, 'fceumm')
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.bios, [])
  })

  await test('Nostalgist.launch with multiple files and bios', async (t: TestContext) => {
    const core = {
      js: 'https://web.libretro.com/fceumm_libretro.js',
      name: 'fceumm',
      wasm: 'https://web.libretro.com/fceumm_libretro.wasm',
    }
    const rom = ['Super Tilt Bro (USA).nes', '240p Test Suite.nes']
    const bios = ['PrBoom.zip', 'FinalBurn Neo (hiscore).zip']

    const nostalgist = await Nostalgist.launch({ bios, core, resolveBios, resolveRom, rom })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, core)

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.core.name, 'fceumm')
    t.assert.strictEqual(emulatorOptions.rom.length, 2)
    t.assert.deepStrictEqual(emulatorOptions.rom[0].name, 'Super Tilt Bro (USA).nes')
    t.assert.deepStrictEqual(emulatorOptions.rom[1].name, '240p Test Suite.nes')
    t.assert.strictEqual(emulatorOptions.bios.length, 2)
    t.assert.deepStrictEqual(emulatorOptions.bios[0].name, 'PrBoom.zip')
    t.assert.deepStrictEqual(emulatorOptions.bios[1].name, 'FinalBurn Neo (hiscore).zip')
  })

  await test('Nostalgist.launch with custom style and size', async (t: TestContext) => {
    const nostalgist = await Nostalgist.launch({
      core: 'fceumm',
      rom: 'flappybird.nes',
      size: { height: 100, width: 100 },
    })

    const options = nostalgist.getOptions()
    t.assert.deepStrictEqual(options.size, { height: 100, width: 100 })
  })

  await test('Nostalgist.launch with shaders', async (t: TestContext) => {
    const nostalgist = await Nostalgist.launch({
      core: 'fceumm',
      rom: 'flappybird.nes',
      shader: 'crt/crt-easymode',
    })

    const { shader } = nostalgist.getEmulatorOptions()
    t.assert.ok(shader[0].name.endsWith('.glslp'))
    t.assert.ok(shader[1].name.endsWith('.glsl'))
    for (const file of shader) {
      t.assert.strictEqual(file.getBlob().type, 'application/octet-stream')
      t.assert.ok(file.getBlob().size > 0)
    }
  })

  await test('Nostalgist.launch with nested options', async (t: TestContext) => {
    Nostalgist.configure({
      retroarchConfig: {
        input_audio_mute: 'a',
        input_menu_toggle: 'nul',
      },
    })

    const nostalgist = await Nostalgist.launch({
      core: 'fceumm',
      retroarchConfig: {
        input_audio_mute: 'b',
        input_max_users: 4,
      },
      rom: 'flappybird.nes',
    })

    const options = nostalgist.getOptions()
    t.assert.partialDeepStrictEqual(options.retroarchConfig, {
      input_audio_mute: 'b',
      input_max_users: 4,
      input_menu_toggle: 'nul',
      menu_driver: 'rgui',
    })
  })

  await test('Nostalgist.launch overwrites the configured core', async (t: TestContext) => {
    Nostalgist.configure({ core: 'nestopia' })
    const core = {
      js: 'https://web.libretro.com/fceumm_libretro.js',
      name: 'fceumm',
      wasm: 'https://web.libretro.com/fceumm_libretro.wasm',
    }
    const nostalgist = await Nostalgist.launch({ core, rom: testNesRomUrl })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, core)
  })

  await test('Nostalgist.launch overwrites the configured custom emscripten core', async (t: TestContext) => {
    const core = {
      js: 'https://web.libretro.com/fceumm_libretro.js',
      name: 'fceumm',
      wasm: 'https://web.libretro.com/fceumm_libretro.wasm',
    }
    Nostalgist.configure({ core })
    const nostalgist = await Nostalgist.launch({ core: 'nestopia', rom: testNesRomUrl })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, 'nestopia')
  })

  await test('Nostalgist.launch with a custom element', async (t: TestContext) => {
    const element = document.createElement('canvas')
    const nostalgist = await Nostalgist.launch({ core: 'nestopia', element, rom: 'flappybird.nes' })

    const options = nostalgist.getOptions()
    t.assert.strictEqual(options.core, 'nestopia')
  })

  await test('Nostalgist[shortcut] with blob', async (t: TestContext) => {
    const nostalgist = await Nostalgist.nes(new Blob())
    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.rom.length, 1)
  })

  await test('Nostalgist.launch with cheats', async (t: TestContext) => {
    const nostalgist = await Nostalgist.launch({
      cheats: ['SXIOPO', { code: '00AE:41', description: 'Totally Invincible P1', enabled: true }],
      core: 'fceumm',
      rom: 'flappybird.nes',
    })

    t.assert.deepStrictEqual(nostalgist.getEmulatorOptions().cheats, [
      { code: 'SXIOPO', enabled: false },
      { code: '00AE:41', description: 'Totally Invincible P1', enabled: true },
    ])
  })

  await test('Nostalgist.launch with onLog', async (t: TestContext) => {
    const nostalgist = await Nostalgist.launch({ core: 'fceumm', onLog, rom: 'flappybird.nes' })

    const emulatorOptions = nostalgist.getEmulatorOptions()
    t.assert.strictEqual(emulatorOptions.onLog, onLog)
  })

  await test('reuses cached core and BIOS files after clearing their loaders', async (t: TestContext) => {
    t.after(() => Nostalgist.clearCache())
    const resolveCoreJs = t.mock.fn(() => new Blob(['core']))
    const resolveCoreWasm = t.mock.fn(() => Uint8Array.of(1))
    const resolveBios = t.mock.fn(() => Uint8Array.of(2))
    const options = {
      bios: 'bios.bin',
      cache: { bios: true, core: true },
      core: 'cached-core',
      resolveBios,
      resolveCoreJs,
      resolveCoreWasm,
    }
    const first = await Nostalgist.launch({ ...options, rom: Uint8Array.of(3) })
    const second = await Nostalgist.launch({ ...options, rom: Uint8Array.of(4) })
    const { bios, core } = first.getEmulatorOptions()
    t.assert.strictEqual(second.getEmulatorOptions().core, core)
    t.assert.strictEqual(second.getEmulatorOptions().bios, bios)
    for (const resolve of [resolveBios, resolveCoreJs, resolveCoreWasm]) {
      t.assert.strictEqual(resolve.mock.callCount(), 1)
    }
    for (const file of [core.js, core.wasm, ...bios]) {
      t.assert.ok(file)
      t.assert.strictEqual(Reflect.get(file, 'urlResolver'), undefined)
      t.assert.strictEqual(Reflect.get(file, 'raw'), undefined)
      t.assert.ok(file.getBlob().size > 0)
    }
  })

  await test('clears input and resolver references when file loading fails', async (t: TestContext) => {
    let failedFile: ResolvableFile | undefined
    await t.assert.rejects(
      ResolvableFile.create({
        raw: new Uint8Array(1),
        signal: new AbortController().signal,
        urlResolver(file) {
          failedFile = file as ResolvableFile
          throw new Error('failed to resolve')
        },
      }),
      /failed to resolve/u,
    )
    t.assert.ok(failedFile)
    for (const field of ['raw', 'signal', 'urlResolver']) {
      t.assert.strictEqual(Reflect.get(failedFile, field), undefined)
    }
  })
})
