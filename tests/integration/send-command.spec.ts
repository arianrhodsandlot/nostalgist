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
    t.assert.strictEqual(emulator.sendCommand('SHOW_MSG hi'), undefined)
    t.assert.strictEqual(emulator.sendCommand('SHOW_MSG hello world\nSAVE_FILES', { expectReply: false }), undefined)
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

  await test('removes one final line ending and rejects a concurrent request', async (t: TestContext) => {
    const commands: string[] = []
    const replies: string[] = []
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({
      Module: {
        EmscriptenReceiveCommandReply: () => replies.shift(),
        EmscriptenSendCommand: (command: string) => commands.push(command),
      },
    }))

    const pending = emulator.sendCommand('VERSION', { expectReply: true })
    await t.assert.rejects(emulator.sendCommand('GET_STATUS', { expectReply: true }), /already awaiting/u)
    replies.push('1.22.2\n')
    t.assert.strictEqual(await pending, '1.22.2')

    const next = emulator.sendCommand('GET_STATUS', { expectReply: true })
    replies.push(' PLAYING  \n\r\n')
    t.assert.strictEqual(await next, ' PLAYING  \n')
    t.assert.deepStrictEqual(commands, ['VERSION', 'GET_STATUS'])
  })

  await test('discards a late reply before accepting another request', async (t: TestContext) => {
    let now = 0
    t.mock.method(performance, 'now', () => now)
    const replies: string[] = []
    const sendCommand = t.mock.fn()
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({
      Module: { EmscriptenReceiveCommandReply: () => replies.shift(), EmscriptenSendCommand: sendCommand },
    }))

    const pending = emulator.sendCommand('VERSION', { expectReply: true })
    now = 1000
    await t.assert.rejects(pending, /timed out waiting/u)
    await t.assert.rejects(emulator.sendCommand('GET_STATUS', { expectReply: true }), /has not replied yet/u)
    t.assert.strictEqual(sendCommand.mock.callCount(), 1)

    replies.push('late reply\n')
    const next = emulator.sendCommand('GET_STATUS', { expectReply: true })
    replies.push('new reply  ')
    t.assert.strictEqual(await next, 'new reply  ')
    t.assert.strictEqual(sendCommand.mock.callCount(), 2)
  })

  await test('validates reply support and single-command requests before sending', async (t: TestContext) => {
    const sendCommand = t.mock.fn()
    const emulator = new Emulator({} as EmulatorOptions)
    t.mock.method(emulator, 'getEmscripten', () => ({ Module: { EmscriptenSendCommand: sendCommand } }))

    await t.assert.rejects(emulator.sendCommand('VERSION', { expectReply: true }), /does not support command replies/u)
    await t.assert.rejects(emulator.sendCommand('VERSION\nGET_STATUS', { expectReply: true }), /single command/u)
    t.assert.strictEqual(sendCommand.mock.callCount(), 0)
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
