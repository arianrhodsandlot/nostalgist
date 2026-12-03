import { keyboardCodeMap } from '../constants/keyboard-code-map.ts'

/**
 * Translates a key name from RetroArch's config, such as `a`, `f2` or `keypad5`, into the `code` property of a
 * `KeyboardEvent`, which is what Emscripten's keyboard handlers expect. `nul` is RetroArch's way of saying unbound.
 */
export function retroarchKeyToKeyboardCode(key?: string) {
  if (!key || key === 'nul') {
    return
  }
  const { length } = key
  // single letters
  if (length === 1) {
    return `Key${key.toUpperCase()}`
  }
  // f1, f2, f3...
  if (key.startsWith('f') && (length === 2 || length === 3)) {
    return key.toUpperCase()
  }
  // num1, num2, num3...
  if (length === 4 && key.startsWith('num')) {
    return `Numpad${key.at(-1)}`
  }
  if (length === 7 && key.startsWith('keypad')) {
    return `Digit${key.at(-1)}`
  }
  return keyboardCodeMap[key] || ''
}
