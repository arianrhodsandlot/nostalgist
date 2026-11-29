import { expect, test } from '@playwright/test'
import type { Nostalgist as NostalgistClass } from '../../src/index.ts'

declare global {
  var Nostalgist: typeof NostalgistClass
  var nostalgist: NostalgistClass
  var audioAnalyser: AnalyserNode | undefined
}

for (const legacy of [false, true]) {
  test(`volume changes audio amplitude (${legacy ? 'legacy' : 'esm'})`, async ({ page }) => {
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
    await page.goto(legacy ? '/?e2e-legacy' : '/?e2e')
    await page.waitForFunction(() => typeof globalThis.Nostalgist === 'function')
    await page.getByRole('heading', { name: 'Static Methods' }).click()
    await page.evaluate(async () => {
      // A minimal NROM program enables a constant pulse tone and loops forever.
      const rom = new Uint8Array(16 + 16_384 + 8192)
      rom.set([0x4e, 0x45, 0x53, 0x1a, 1, 1])
      rom.set(
        [
          0x78, 0xa9, 0x01, 0x8d, 0x15, 0x40, 0xa9, 0xbf, 0x8d, 0x00, 0x40, 0xa9, 0xfd, 0x8d, 0x02, 0x40, 0xa9, 0x08,
          0x8d, 0x03, 0x40, 0x4c, 0x15, 0x80,
        ],
        16,
      )
      rom.set([0x00, 0x80, 0x00, 0x80, 0x00, 0x80], 16 + 16_384 - 6)
      globalThis.nostalgist = await globalThis.Nostalgist.nes({
        rom: { fileContent: rom, fileName: 'tone.nes' },
        volume: 0,
      })
    })

    function amplitude() {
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

    await page.waitForFunction(() => Boolean(globalThis.audioAnalyser))
    const audioStartTime = await page.evaluate(() => globalThis.audioAnalyser?.context.currentTime ?? 0)
    await page.waitForFunction(
      (startTime) => (globalThis.audioAnalyser?.context.currentTime ?? 0) > startTime + 0.25,
      audioStartTime,
    )
    await expect.poll(amplitude).toBe(0)
    if (legacy) {
      await expect(page.evaluate(() => globalThis.nostalgist.setVolume(1))).rejects.toThrow(
        'this RetroArch build does not support setting volume',
      )
      await page.evaluate(() => globalThis.nostalgist.exit())
      return
    }
    await page.evaluate(() => globalThis.nostalgist.setVolume(1))
    await expect.poll(amplitude).toBeGreaterThan(0.01)
    const fullAmplitude = await amplitude()
    await page.evaluate(() => globalThis.nostalgist.setVolume(0.5))
    await expect.poll(async () => (await amplitude()) / fullAmplitude).toBeGreaterThan(0.45)
    await expect.poll(async () => (await amplitude()) / fullAmplitude).toBeLessThan(0.55)
    await page.evaluate(() => globalThis.nostalgist.setVolume(0))
    await expect.poll(amplitude).toBe(0)
    await page.evaluate(() => globalThis.nostalgist.setVolume(1))
    await expect.poll(amplitude).toBeGreaterThan(0.01)
    await page.evaluate(() => globalThis.nostalgist.exit())
  })
}
