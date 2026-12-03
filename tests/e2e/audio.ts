import type { Page } from '@playwright/test'

declare global {
  var audioAnalyser: AnalyserNode | undefined
}

export async function launchWithTone(page: Page) {
  await page.addInitScript(() => {
    const { connect } = AudioNode.prototype
    AudioNode.prototype.connect = function connectAudio(
      this: AudioNode,
      destination: AudioNode | AudioParam,
      ...args: number[]
    ) {
      if (destination instanceof AudioDestinationNode) {
        globalThis.audioAnalyser ??= this.context.createAnalyser()
        Reflect.apply(connect, this, [globalThis.audioAnalyser])
      }
      return Reflect.apply(connect, this, [destination, ...args])
    } as typeof connect
  })
  await page.goto('/?e2e')
  await page.getByText('launchWithTone', { exact: true }).click()
  await page.waitForFunction(() => Boolean(globalThis.audioAnalyser))
  const startTime = await page.evaluate(() => globalThis.audioAnalyser?.context.currentTime ?? 0)
  await page.waitForFunction((time) => (globalThis.audioAnalyser?.context.currentTime ?? 0) > time + 0.25, startTime)
}

export function getAmplitude(page: Page) {
  return page.evaluate(() => {
    const analyser = globalThis.audioAnalyser
    if (!analyser) {
      return -1
    }
    const samples = new Float32Array(analyser.fftSize)
    analyser.getFloatTimeDomainData(samples)
    return Math.sqrt(samples.reduce((sum, sample) => sum + sample ** 2, 0) / samples.length)
  })
}
