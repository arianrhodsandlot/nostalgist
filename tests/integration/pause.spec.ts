import { describe, test, type TestContext } from 'node:test'
import type { EmulatorOptions } from '../../src/classes/emulator-options.ts'
import { Emulator } from '../../src/classes/emulator.ts'

function createRunningEmulator() {
  const emulator = new Emulator({} as EmulatorOptions)
  Object.assign(emulator, { gameStatus: 'running' })
  return emulator
}

await describe('pause and resume', async () => {
  await test('uses dedicated commands on every call', (t: TestContext) => {
    const emulator = createRunningEmulator()
    const pause = t.mock.fn()
    const unpause = t.mock.fn()
    const sendCommand = t.mock.method(emulator, 'sendCommand', t.mock.fn())
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: { _cmd_pause: pause, _cmd_unpause: unpause } }))

    emulator.pause()
    t.assert.strictEqual(emulator.getStatus(), 'paused')
    emulator.pause()
    t.assert.strictEqual(emulator.getStatus(), 'paused')
    emulator.resume()
    t.assert.strictEqual(emulator.getStatus(), 'running')
    emulator.resume()
    t.assert.strictEqual(emulator.getStatus(), 'running')
    t.assert.strictEqual(pause.mock.callCount(), 2)
    t.assert.strictEqual(unpause.mock.callCount(), 2)
    t.assert.strictEqual(sendCommand.mock.callCount(), 0)
  })

  await test('throws for unsupported builds without falling back', (t: TestContext) => {
    const emulator = createRunningEmulator()
    const sendCommand = t.mock.method(emulator, 'sendCommand', t.mock.fn())
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: {} }))

    t.assert.throws(() => emulator.pause(), { message: /"_cmd_pause".*v1\.21\.0/u, name: 'TypeError' })
    t.assert.strictEqual(emulator.getStatus(), 'running')
    t.assert.throws(() => emulator.resume(), { message: /"_cmd_unpause".*v1\.21\.0/u, name: 'TypeError' })
    t.assert.strictEqual(sendCommand.mock.callCount(), 0)
  })

  await test('records a pre-launch pause without reaching RetroArch', (t: TestContext) => {
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => {
      throw new Error('RetroArch has not started')
    })

    emulator.pause()
    t.assert.strictEqual(emulator.getStatus(), 'paused')
    emulator.pause()
    emulator.resume()
  })

  await test('leaves a terminated emulator alone', (t: TestContext) => {
    const emulator = createRunningEmulator()
    t.mock.method(emulator, 'getEmscripten', () => {
      throw new Error('RetroArch has exited')
    })
    emulator.exit()

    emulator.pause()
    emulator.resume()
    t.assert.strictEqual(emulator.getStatus(), 'terminated')
  })

  await test('tears down an acquired runtime once even if exit re-enters', (t: TestContext) => {
    const emulator = createRunningEmulator()
    const exit = t.mock.fn(() => emulator.exit())
    const freeAudio = t.mock.fn()
    const freeBrowser = t.mock.fn()
    const removeAllEventListeners = t.mock.fn()
    Object.assign(emulator, {
      emscripten: { exit, freeAudio, freeBrowser, JSEvents: { removeAllEventListeners } },
      mainInvoked: true,
    })

    emulator.exit()
    emulator.exit()

    for (const cleanup of [exit, freeAudio, freeBrowser, removeAllEventListeners]) {
      t.assert.strictEqual(cleanup.mock.callCount(), 1)
    }
    t.assert.throws(() => emulator.getEmscripten(), /the emulator has exited/u)
  })

  await test('callCommand validates the export and calls it when present', (t: TestContext) => {
    const emulator = new Emulator({} as EmulatorOptions)
    const savefiles = t.mock.fn()
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: { _cmd_savefiles: savefiles } }))

    t.assert.throws(() => emulator.callCommand('_cmd_missing'), {
      message: /"_cmd_missing".*v1\.21\.0/u,
      name: 'TypeError',
    })
    emulator.callCommand('_cmd_savefiles')
    t.assert.strictEqual(savefiles.mock.callCount(), 1)
  })

  await test('restart resets and unpauses a paused game', (t: TestContext) => {
    const emulator = createRunningEmulator()
    const commands: string[] = []
    t.mock.method(emulator, 'getEmscripten', () => ({
      Module: {
        _cmd_pause: t.mock.fn(),
        _cmd_reset: () => commands.push('reset'),
        _cmd_unpause: () => commands.push('unpause'),
      },
    }))

    emulator.pause()
    emulator.restart()
    t.assert.deepStrictEqual(commands, ['reset', 'unpause'])
    t.assert.strictEqual(emulator.getStatus(), 'running')
  })
})
