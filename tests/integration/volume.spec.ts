import { describe, test, type TestContext } from 'node:test'
import type { EmulatorOptions } from '../../src/classes/emulator-options.ts'
import { Emulator } from '../../src/classes/emulator.ts'
import { volumeToDecibels } from '../../src/libs/volume.ts'
import type { RetroArchEmscriptenModule } from '../../src/types/retroarch-emscripten.ts'

await describe('volume', async () => {
  await test('converts linear gain to decibels, including exact silence', (t: TestContext) => {
    t.assert.strictEqual(volumeToDecibels(1), 0)
    t.assert.ok(Math.abs(volumeToDecibels(0.5) + 6.0206) < 0.0001)
    t.assert.strictEqual(volumeToDecibels(0.1), -20)
    t.assert.strictEqual(volumeToDecibels(0), -Infinity)
  })

  await test('rejects invalid gains', (t: TestContext) => {
    for (const volume of [-1, 1.1, Number.NaN, Infinity, -Infinity, '0.5', null]) {
      t.assert.throws(() => volumeToDecibels(volume as number), RangeError)
    }
  })

  await test('sets the native volume and rejects invalid values before calling it', (t: TestContext) => {
    const setVolume = t.mock.fn()
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: { _cmd_set_volume: setVolume } }))
    emulator.setVolume(0.5)
    emulator.setVolume(0)
    emulator.setVolume(1)
    t.assert.deepStrictEqual(
      setVolume.mock.calls.map(({ arguments: args }) => args),
      [[volumeToDecibels(0.5)], [-Infinity], [0]],
    )
    t.assert.throws(() => emulator.setVolume(2), RangeError)
    t.assert.strictEqual(setVolume.mock.callCount(), 3)
  })

  await test('reports unsupported builds', (t: TestContext) => {
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: {} as RetroArchEmscriptenModule }))
    t.assert.throws(() => emulator.setVolume(0.5), /does not support setting volume/u)
  })
})
