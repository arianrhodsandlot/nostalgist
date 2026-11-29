import { describe, test, type TestContext } from 'node:test'
import {
  applyCheats,
  normalizeCheat,
  parseCheatFile,
  resolveCheatTargets,
  supportsCheats,
} from '../../src/libs/cheats.ts'
import type { RetroArchEmscriptenModule } from '../../src/types/retroarch-emscripten.ts'

function createFakeModule(t: TestContext) {
  const calls: string[] = []
  const module = {
    _cmd_cheat_apply_cheats: t.mock.fn(() => calls.push('apply')),
    _cmd_cheat_realloc: t.mock.fn((size: number) => calls.push(`realloc ${size}`)),
    _cmd_cheat_set_code: t.mock.fn((index: number, pointer: number) => calls.push(`set ${index} to ${pointer}`)),
    _free: t.mock.fn((pointer: number) => calls.push(`free ${pointer}`)),
    stringToNewUTF8: t.mock.fn((code: string) => {
      calls.push(`alloc ${code}`)
      return 100
    }),
  } as unknown as RetroArchEmscriptenModule
  return { calls, module }
}

// shaped after the files in https://github.com/libretro/libretro-database/tree/master/cht
const cheatFile = `cheats = 5

cheat0_desc = "Infinite Lives"
cheat0_code = "SXIOPO"
cheat0_enable = false

cheat1_desc = "Totally Invincible"
cheat1_code = "00AE:41"
cheat1_enable = true

cheat2_desc = "Keep Weapon After Dying"
cheat2_code = ""
cheat2_enable = false

cheat3_desc = "Watched By RetroArch"
cheat3_code = "00B0:FE"
cheat3_handler = 1
cheat3_enable = false

cheat4_code = "PEUZUGAA"
cheat4_enable = false
`

const cheats = [
  { code: 'SXIOPO', description: 'Invincible', enabled: false },
  { code: '00AE:41', description: 'Infinite Lives', enabled: true },
  { code: '0033:09', description: 'Invincible', enabled: false },
  { code: 'PEUZUGAA', enabled: false },
]

await describe('cheats', async () => {
  await describe('normalizeCheat', async () => {
    await test('turns a code into a cheat', (t: TestContext) => {
      t.assert.deepStrictEqual(normalizeCheat('SXIOPO'), { code: 'SXIOPO', enabled: false })
    })

    await test('leaves a cheat disabled unless it says otherwise', (t: TestContext) => {
      t.assert.deepStrictEqual(normalizeCheat({ code: 'SXIOPO' }), { code: 'SXIOPO', enabled: false })
      t.assert.deepStrictEqual(normalizeCheat({ code: 'SXIOPO', enabled: true }), {
        code: 'SXIOPO',
        enabled: true,
      })
    })

    await test('keeps a description, and omits an empty one', (t: TestContext) => {
      t.assert.deepStrictEqual(normalizeCheat({ code: 'SXIOPO', description: 'Infinite Lives' }), {
        code: 'SXIOPO',
        description: 'Infinite Lives',
        enabled: false,
      })
      t.assert.deepStrictEqual(normalizeCheat({ code: 'SXIOPO', description: '' }), {
        code: 'SXIOPO',
        enabled: false,
      })
    })
  })

  await describe('parseCheatFile', async () => {
    await test('reads the cheats a core can apply', (t: TestContext) => {
      // the entry without a code, and the one RetroArch handles itself, can not be applied through a core
      t.assert.deepStrictEqual(parseCheatFile(cheatFile), [
        { code: 'SXIOPO', description: 'Infinite Lives', enabled: false },
        { code: '00AE:41', description: 'Totally Invincible', enabled: true },
        { code: 'PEUZUGAA', enabled: false },
      ])
    })

    await test('rejects content that is not a cheat file', (t: TestContext) => {
      t.assert.throws(() => parseCheatFile('./Contra (USA).cht'), /does not look like a RetroArch cheat file/u)
    })

    await test('rejects a count that would never finish being iterated', (t: TestContext) => {
      t.assert.throws(() => parseCheatFile('cheats = Infinity'), /invalid number of cheats/u)
      t.assert.throws(() => parseCheatFile('cheats = 1e309'), /invalid number of cheats/u)
      t.assert.throws(() => parseCheatFile('cheats = -1'), /invalid number of cheats/u)
      t.assert.throws(() => parseCheatFile('cheats = many'), /invalid number of cheats/u)
    })

    await test('reads a file that declares no cheats', (t: TestContext) => {
      t.assert.deepStrictEqual(parseCheatFile('cheats = 0'), [])
    })
  })

  await describe('resolveCheatTargets', async () => {
    await test('resolves an index', (t: TestContext) => {
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 1), [1])
    })

    await test('resolves a description, and every cheat sharing it', (t: TestContext) => {
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 'Infinite Lives'), [1])
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 'Invincible'), [0, 2])
    })

    await test('falls back to a code when no description matches', (t: TestContext) => {
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 'PEUZUGAA'), [3])
    })

    await test('resolves nothing when the target points at no cheat', (t: TestContext) => {
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 'Unknown'), [])
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 4), [])
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, -1), [])
      t.assert.deepStrictEqual(resolveCheatTargets(cheats, 1.5), [])
      t.assert.deepStrictEqual(resolveCheatTargets([], 0), [])
    })
  })

  await describe('supportsCheats', async () => {
    await test('detects the cores built without the cheat functions', (t: TestContext) => {
      t.assert.strictEqual(supportsCheats(createFakeModule(t).module), true)
      t.assert.strictEqual(supportsCheats({} as RetroArchEmscriptenModule), false)
    })
  })

  await describe('applyCheats', async () => {
    await test('rebuilds the list, handing over each code and releasing it right away', (t: TestContext) => {
      const { calls, module } = createFakeModule(t)
      applyCheats(module, [normalizeCheat('AAA'), normalizeCheat('BBB')])
      t.assert.deepStrictEqual(calls, [
        'realloc 0',
        'realloc 2',
        'alloc AAA',
        'set 0 to 100',
        'free 100',
        'alloc BBB',
        'set 1 to 100',
        'free 100',
        'apply',
      ])
    })

    await test('keeps a single slot so that the core gets reset when every cheat is removed', (t: TestContext) => {
      const { calls, module } = createFakeModule(t)
      applyCheats(module, [])
      t.assert.deepStrictEqual(calls, ['realloc 0', 'realloc 1', 'apply', 'realloc 0'])
    })
  })
})
