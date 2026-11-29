import { describe, test, type TestContext } from 'node:test'
import { retroarchKeyToKeyboardCode } from '../../src/libs/keyboard.ts'

await describe('keyboard', async () => {
  await test('translates the key names RetroArch spells out', (t: TestContext) => {
    t.assert.strictEqual(retroarchKeyToKeyboardCode('a'), 'KeyA')
    t.assert.strictEqual(retroarchKeyToKeyboardCode('f2'), 'F2')
    t.assert.strictEqual(retroarchKeyToKeyboardCode('f12'), 'F12')
    t.assert.strictEqual(retroarchKeyToKeyboardCode('num3'), 'Numpad3')
    t.assert.strictEqual(retroarchKeyToKeyboardCode('keypad5'), 'Digit5')
  })

  await test('looks the remaining names up in the code map', (t: TestContext) => {
    t.assert.strictEqual(retroarchKeyToKeyboardCode('enter'), 'Enter')
    t.assert.strictEqual(retroarchKeyToKeyboardCode('rshift'), 'ShiftRight')
    t.assert.strictEqual(retroarchKeyToKeyboardCode('unknown_key'), '')
  })

  await test('treats unbound and missing keys as no input', (t: TestContext) => {
    t.assert.strictEqual(retroarchKeyToKeyboardCode('nul'), undefined)
    t.assert.strictEqual(retroarchKeyToKeyboardCode(''), undefined)
    t.assert.strictEqual(retroarchKeyToKeyboardCode(undefined), undefined)
  })
})
