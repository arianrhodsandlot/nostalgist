import { vendors } from './vendors.ts'

const { path } = vendors

export function urlBaseName(url: string) {
  let pathname = url
  try {
    pathname = new URL(url).pathname
  } catch {}
  const name = path.basename(pathname)
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

let i = 0
function id() {
  i += 1
  return i
}

export function generateValidFileName(extension = 'bin') {
  return `data${id()}.${extension}`
}

export function extractValidFileName(url: string) {
  let baseName = urlBaseName(url) || ''
  baseName = baseName.replaceAll(/["%*/:<>?\\|]/gu, '-')
  const extractedExtension = path.parse(baseName).ext
  if (extractedExtension) {
    return baseName
  }
  return ''
}

export function isAbsoluteUrl(string: string) {
  if (!string) {
    return false
  }
  if (typeof string !== 'string') {
    return false
  }
  const absolutePrefixes = ['http://', 'https://', '//', 'data:', 'blob:']
  return absolutePrefixes.some((absolutePrefix) => string.startsWith(absolutePrefix))
}

export function updateStyle(element: HTMLElement, style: Partial<CSSStyleDeclaration>) {
  if (!element) {
    return
  }
  for (const rule in style) {
    const value = style[rule]
    // @ts-expect-error null means to delete the rule
    element.style[rule] = value || null
  }
}

export function delay(time: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, time)
  })
}

export function isNil(obj: unknown): obj is null | undefined {
  return obj === undefined || obj === null
}

function isPlainObject(obj: any) {
  if (isNil(obj)) {
    return false
  }
  return obj.constructor === Object || !obj.constructor
}

function mergeProperty(target: any, source: any, key: string) {
  const targetValue = target[key]
  const sourceValue = source[key]
  if (isNil(targetValue)) {
    target[key] = sourceValue
  } else if (Array.isArray(targetValue) && Array.isArray(sourceValue)) {
    target[key] = [...targetValue, ...sourceValue]
  } else if (isPlainObject(targetValue) && isPlainObject(sourceValue)) {
    target[key] = isPlainObject(targetValue) ? target[key] : {}
    merge(target[key], sourceValue)
  } else {
    target[key] = sourceValue
  }
}

export function merge(target: any, ...sources: any[]) {
  if (sources.length === 1) {
    const [source] = sources
    for (const key in source) {
      mergeProperty(target, source, key)
    }
  } else {
    for (const source of sources) {
      merge(target, source)
    }
  }
}

function sameDescriptor(left: PropertyDescriptor | undefined, right: PropertyDescriptor | undefined) {
  return (
    left?.configurable === right?.configurable &&
    left?.enumerable === right?.enumerable &&
    left?.writable === right?.writable &&
    left?.get === right?.get &&
    left?.set === right?.set &&
    Object.is(left?.value, right?.value)
  )
}

export function restoreProperty(target: object, key: PropertyKey, previous: PropertyDescriptor | undefined) {
  const installed = Object.getOwnPropertyDescriptor(target, key)
  if (sameDescriptor(previous, installed)) {
    return
  }
  return () => {
    if (sameDescriptor(Object.getOwnPropertyDescriptor(target, key), installed)) {
      if (previous) {
        Reflect.defineProperty(target, key, previous)
      } else {
        Reflect.deleteProperty(target, key)
      }
    }
  }
}

export function overrideProperty(target: object, key: PropertyKey, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(target, key)
  if (
    Reflect.defineProperty(target, key, {
      configurable: previous?.configurable ?? true,
      enumerable: previous?.enumerable ?? true,
      value,
      writable: true,
    })
  ) {
    return restoreProperty(target, key, previous)
  }
}

export function checkIsAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) {
    throw new Error('Launch aborted')
  }
}

export function padZero(number: number) {
  return (number < 10 ? '0' : '') + number
}

type ResolvableWrapped<T> = ((...args: any[]) => T) | Promise<T>
export type Resolvable<T> = ResolvableWrapped<ResolvableWrapped<T>> | ResolvableWrapped<T> | T
export async function getResult<T = any>(value: Resolvable<T>): Promise<T> {
  if (!value) {
    return value
  }

  // @ts-expect-error it's safe here
  if (typeof value?.then === 'function') {
    return getResult(await value)
  }

  if (typeof value === 'function') {
    // @ts-expect-error it's safe here
    return getResult(value())
  }

  return value as T
}

export function isResolvableFileContent(value: any) {
  if (typeof value === 'string') {
    return true
  }
  const resolvableClasses = [
    globalThis.Response,
    globalThis.Uint8Array,
    globalThis.URL,
    globalThis.Request,
    globalThis.Response,
    globalThis.FileSystemFileHandle,
    globalThis.Blob,
  ]
  return resolvableClasses.some((clazz) => clazz && value instanceof clazz)
}

export function isResolvableFileInput(value: any): boolean {
  if (typeof value === 'string') {
    return true
  }
  if ('fileContent' in value) {
    return true
  }
  if (Array.isArray(value)) {
    return value.every((item) => isResolvableFileInput(item))
  }
  return isResolvableFileContent(value)
}

export function isZip(uint8Array: Uint8Array) {
  return (
    uint8Array[0] === 0x50 &&
    uint8Array[1] === 0x4b &&
    (uint8Array[2] === 0x03 || uint8Array[2] === 0x05 || uint8Array[2] === 0x07) &&
    (uint8Array[3] === 0x04 || uint8Array[3] === 0x06 || uint8Array[3] === 0x08)
  )
}
