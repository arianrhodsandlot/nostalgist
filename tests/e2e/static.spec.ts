import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'
import type { Nostalgist as NostalgistClass } from '../../src/index.ts'
import { getAmplitude, launchWithTone } from './audio.ts'

test.describe('static methods', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?e2e')
  })

  test('launch nes', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('launch-nes.png')
  })

  test('processes commands queued before start', async ({ page }) => {
    const modulePath = fileURLToPath(new URL('../../dist/nostalgist.js', import.meta.url)).replaceAll('\\', '/')
    const reply = await page.evaluate(async (moduleUrl) => {
      const { Nostalgist }: { Nostalgist: typeof NostalgistClass } = await import(moduleUrl)
      const nostalgist = await Nostalgist.prepare({ core: 'fceumm', rom: 'pong1k.nes' })
      const module = nostalgist.getEmscriptenModule() as unknown as {
        EmscriptenReceiveCommandReply: () => string | undefined
      }
      nostalgist.sendCommand('SHOW_MSG Starting game\nVERSION')
      await nostalgist.start()

      for (let frame = 0; frame < 120; frame += 1) {
        const value = module.EmscriptenReceiveCommandReply()
        if (value !== undefined) {
          return value
        }
        await new Promise(requestAnimationFrame)
      }
    }, `/@fs/${modulePath}`)

    expect(reply).toMatch(/^\d+\.\d+\.\d+/u)
  })

  test('launch megadrive', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('launch-megadrive.png')
  })

  test('launch gbc', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('gbc', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('launch-gbc.png')
  })

  test('launch size', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchSize', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(2000)
    await expect(canvas).toHaveScreenshot('launch-size.png')
  })

  test('launch with a crt shader', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchShader', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await canvas.click()
    await page.waitForTimeout(2000)
    await expect(canvas).toHaveScreenshot('launch-shader.png')
  })

  test('launch and cancel', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchAndCancel', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).not.toBeAttached()
  })

  test('launch with hooks', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchWithHooks', { exact: true }).click()
    const event1 = await page.waitForEvent('console')
    expect(event1.text()).toBe('object beforeLaunch')
    const event2 = await page.waitForEvent('console')
    expect(event2.text()).toBe('object onLaunch')
  })

  test('launch with logging', async ({ page }) => {
    await page.getByText('launchWithLogging', { exact: true }).click()
    const event = await page.waitForEvent('console', (consoleMessage) => consoleMessage.text().startsWith('onLog '))

    // both RetroArch and the core were heard from, which is only knowable by having parsed their level tags
    expect(event.text()).toBe('onLog core,frontend')
  })

  test('launch with tone', async ({ page }) => {
    await launchWithTone(page)
    await expect.poll(() => getAmplitude(page)).toBeGreaterThan(0.01)
  })

  test('launch with an initial state', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchState', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('launch-state.png')
  })

  test('launch with an initial sram', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchConstantSRAM', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)
    await page.keyboard.press('Enter', { delay: 100 })
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('launch-sram.png')
  })

  test('launch with resolvable files', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    const buttons = ['launchURLStrings', 'launchURLs', 'launchRequests', 'launchResponses', 'launchArrayBuffers']
    for (const button of buttons) {
      await page.getByText(button, { exact: true }).click()
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(1000)
      await expect(canvas).toHaveScreenshot('launch-nes.png')

      await page.getByText('exit', { exact: true }).click()
      await expect(canvas).not.toBeAttached()
    }
  })

  test('launch with cache', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('launchWithCache', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('launch-with-cache.png')
    await page.getByText('exit', { exact: true }).click()

    await page.getByText('launchWithCache', { exact: true }).click()
    await page.waitForTimeout(800)
    await expect(canvas).toHaveScreenshot('launch-with-cache.png')
  })
})
