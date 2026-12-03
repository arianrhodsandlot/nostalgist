import type { NostalgistCheat, NostalgistCheatInput, NostalgistCheatTarget } from '../types/nostalgist-options.ts'
import type { RetroArchEmscriptenModule } from '../types/retroarch-emscripten.ts'
import { vendors } from './vendors.ts'

const { ini } = vendors

/**
 * RetroArch's own cheats are handled by the frontend instead of the core, and are described by an address and a
 * value rather than by a code. `cmd_cheat_set_code` has no way to express them.
 * See https://github.com/libretro/RetroArch/blob/master/cheat_manager.h
 */
const retroArchHandledCheat = 1

/** Turns whatever was passed as a cheat into a cheat whose `enabled` is always set. */
export function normalizeCheat(cheat: NostalgistCheatInput): NostalgistCheat {
  const { code, description, enabled } = typeof cheat === 'string' ? { code: cheat } : cheat
  return { code, ...(description ? { description } : {}), enabled: enabled === true }
}

/**
 * Parses the content of a [RetroArch cheat file](https://github.com/libretro/libretro-database/tree/master/cht).
 * Bear in mind that these files tend to mark every cheat as disabled, so `enableCheat` will likely be needed
 * after loading one.
 */
export function parseCheatFile(content: string): NostalgistCheat[] {
  const parsed = ini.parse(content)
  if (!('cheats' in parsed)) {
    throw new Error('the content does not look like a RetroArch cheat file')
  }

  // a count of `Infinity`, or anything else that is not a count, would otherwise loop forever
  const count = Number(parsed.cheats)
  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(`the cheat file declares an invalid number of cheats: ${parsed.cheats}`)
  }

  const cheats: NostalgistCheat[] = []
  for (let index = 0; index < count; index += 1) {
    const code = parsed[`cheat${index}_code`]
    // cheat files do contain entries without a code, which RetroArch would not apply either
    if (!code || Number(parsed[`cheat${index}_handler`]) === retroArchHandledCheat) {
      continue
    }
    cheats.push(
      normalizeCheat({
        code,
        description: parsed[`cheat${index}_desc`],
        enabled: parsed[`cheat${index}_enable`] === true,
      }),
    )
  }
  return cheats
}

/**
 * Finds the cheats a target points at, which is an index, a description, or a code, in that order.
 * Every match is returned, because cheat files do contain repeated descriptions, and nothing is returned
 * when the target points at no cheat at all.
 */
export function resolveCheatTargets(cheats: NostalgistCheat[], target: NostalgistCheatTarget): number[] {
  if (typeof target === 'number') {
    return Number.isInteger(target) && target >= 0 && target < cheats.length ? [target] : []
  }

  const byDescription = cheats.flatMap((cheat, index) => (cheat.description === target ? [index] : []))
  if (byDescription.length > 0) {
    return byDescription
  }
  return cheats.flatMap((cheat, index) => (cheat.code === target ? [index] : []))
}

/** Whether the core exposes the cheat functions, which only cores built from RetroArch v1.21.0 or later do. */
export function supportsCheats(Module: RetroArchEmscriptenModule) {
  return '_cmd_cheat_realloc' in Module
}

/**
 * Rebuilds RetroArch's cheat list so that it contains exactly the given cheats.
 * Rebuilding, instead of toggling individual cheats, keeps the caller's cheat list the only source of truth,
 * and avoids `cmd_cheat_toggle_index`, which flips a cheat's state rather than setting it.
 */
export function applyCheats(Module: RetroArchEmscriptenModule, cheats: NostalgistCheat[]) {
  const {
    _cmd_cheat_apply_cheats: applyCheatsToCore,
    _cmd_cheat_realloc: realloc,
    _cmd_cheat_set_code: setCode,
    _free: free,
  } = Module

  // shrinking keeps the remaining slots, so everything is released first to avoid leaving a stale cheat behind
  realloc(0)
  // `cmd_cheat_apply_cheats` returns early while the list is empty, so a slot is needed for it to reset the core
  realloc(Math.max(cheats.length, 1))

  for (const [index, { code }] of cheats.entries()) {
    const pointer = Module.stringToNewUTF8(code)
    // the code is copied by RetroArch, so the pointer can be released right away
    setCode(index, pointer)
    free(pointer)
  }

  applyCheatsToCore()

  if (cheats.length === 0) {
    realloc(0)
  }
}
