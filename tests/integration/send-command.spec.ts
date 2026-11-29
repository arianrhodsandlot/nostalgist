import { describe, test, type TestContext } from 'node:test'
import type { EmulatorOptions } from '../../src/classes/emulator-options.ts'
import { Emulator } from '../../src/classes/emulator.ts'
import type { ResolvableFile } from '../../src/classes/resolvable-file.ts'

await describe('sendCommand', async () => {
  await test('queues verbatim strings before the runloop starts without using the filesystem', (t: TestContext) => {
    const sendCommand = t.mock.fn()
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: { EmscriptenSendCommand: sendCommand } }))

    t.assert.strictEqual(emulator.getStatus(), 'initial')
    emulator.sendCommand('SHOW_MSG hi')
    emulator.sendCommand('SHOW_MSG hello world\nSAVE_FILES')
    t.assert.deepStrictEqual(
      sendCommand.mock.calls.map(({ arguments: args }) => args),
      [['SHOW_MSG hi'], ['SHOW_MSG hello world\nSAVE_FILES']],
    )
  })

  await test('requires the Emscripten command helper', (t: TestContext) => {
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: {} }))
    t.assert.throws(() => emulator.sendCommand('SAVE_FILES'), { message: /v1\.21\.0/u, name: 'TypeError' })
  })

  await test('queues SCREENSHOT while the owning methods use native exports', async (t: TestContext) => {
    const sendCommand = t.mock.fn()
    const loadState = t.mock.fn()
    const reset = t.mock.fn()
    const saveState = t.mock.fn()
    const takeScreenshot = t.mock.fn()
    const unpause = t.mock.fn(() => t.assert.strictEqual(reset.mock.callCount(), 1))
    const emulator = new Emulator({
      core: { name: 'fceumm' },
      retroarchConfig: {},
      rom: [{ baseName: 'test' }],
    } as EmulatorOptions)
    Object.assign(emulator, {
      fileSystem: {
        unlink: t.mock.fn(),
        waitForFile: () => Promise.resolve(new Uint8Array(1)),
        writeFile: () => Promise.resolve(),
      },
      gameStatus: 'paused',
    })
    t.mock.method(emulator, 'getEmscripten', () => ({
      Module: {
        _cmd_load_state: loadState,
        _cmd_reset: reset,
        _cmd_save_state: saveState,
        _cmd_take_screenshot: takeScreenshot,
        _cmd_unpause: unpause,
        EmscriptenSendCommand: sendCommand,
      },
    }))

    emulator.sendCommand('SCREENSHOT')
    t.assert.strictEqual(takeScreenshot.mock.callCount(), 0)
    await emulator.screenshot()
    await emulator.saveState()
    await emulator.loadState({} as ResolvableFile)
    emulator.restart()

    t.assert.strictEqual(takeScreenshot.mock.callCount(), 1)
    t.assert.strictEqual(saveState.mock.callCount(), 1)
    t.assert.strictEqual(loadState.mock.callCount(), 1)
    t.assert.strictEqual(reset.mock.callCount(), 1)
    t.assert.strictEqual(unpause.mock.callCount(), 1)
    t.assert.deepStrictEqual(
      sendCommand.mock.calls.map(({ arguments: args }) => args),
      [['SCREENSHOT']],
    )
  })
})
