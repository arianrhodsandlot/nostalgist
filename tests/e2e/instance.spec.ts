import { expect, test } from '@playwright/test'
import { getAmplitude, launchWithTone } from './audio.ts'

test.describe('instance methods', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/?e2e')
  })

  test('processes commands queued before start', async ({ page }) => {
    const prepare = page.getByRole('button', { exact: true, name: 'prepareNes' })
    await prepare.click()
    await expect(prepare).toBeEnabled({ timeout: 15_000 })

    const [reply] = await Promise.all([
      page.waitForEvent('console', (message) => message.text().startsWith('RetroArch version ')),
      (async () => {
        await page.getByRole('button', { exact: true, name: 'getCommandReply' }).click()
        await page.getByRole('button', { exact: true, name: 'start' }).click()
      })(),
    ])
    expect(reply.text()).toMatch(/^RetroArch version \d+\.\d+\.\d+$/u)
  })

  test('save state', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await page.getByText('saveState', { exact: true }).click()
    const event = await page.waitForEvent('console', (consoleMessage) => consoleMessage.type() === 'info')
    const [message] = event.args()
    expect(message.toString()).toBe('{state: Blob, thumbnail: Blob}')
  })

  test('load state', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('gbc', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await expect(canvas).toHaveScreenshot('load-state-pristine.png')

    await canvas.press('Enter', { delay: 500 })
    await expect(canvas).toHaveScreenshot('load-state-touched.png')

    await page.getByText('saveState', { exact: true }).click()
    await page.waitForEvent('console', (consoleMessage) => consoleMessage.type() === 'info')

    await page.getByText('restart', { exact: true }).click()
    await expect(canvas).toHaveScreenshot('load-state-pristine.png')

    await page.getByText('loadState', { exact: true }).click()
    await page.waitForTimeout(1000) // loading state can be slow
    await expect(canvas).toHaveScreenshot('load-state-touched.png')
  })

  test('restart', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)

    await expect(canvas).toHaveScreenshot('restart-pristine.png')

    await canvas.press('Enter', { delay: 1000 })
    await expect(canvas).not.toHaveScreenshot('restart-pristine.png')

    await page.getByText('restart', { exact: true }).click()

    await page.waitForTimeout(1000)
    await expect(canvas).toHaveScreenshot('restart-pristine.png')
  })

  test('pause and resume', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await canvas.press('Enter', { delay: 800 })

    await page.getByText('pause', { exact: true }).click()
    await expect(canvas).toHaveScreenshot('pause-and-resume.png')
    await page.waitForTimeout(500)
    await expect(canvas).toHaveScreenshot('pause-and-resume.png')

    await page.getByText('resume', { exact: true }).click()
    await page.waitForTimeout(2000)
    await expect(canvas).not.toHaveScreenshot('pause-and-resume.png', { maxDiffPixels: 100 })
  })

  test('press', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await expect(canvas).toHaveScreenshot('press-pristine.png')

    // show the game info
    await page.getByText('pressA', { exact: true }).click()
    await page.waitForTimeout(300)
    await expect(canvas).toHaveScreenshot('press-a.png')

    // hide the game info
    await page.getByText('pressA', { exact: true }).click()
    await page.waitForTimeout(300)
    await expect(canvas).toHaveScreenshot('press-pristine.png')

    // enter the game
    await page.getByText('pressStart', { exact: true }).click()
    await page.waitForTimeout(300)
    await expect(canvas).toHaveScreenshot('press-start.png')
  })

  test('screenshot', async ({ page }) => {
    const canvas = page.locator('#canvas')
    const screenshot = page.locator('#screenshot')
    await expect(canvas).not.toBeAttached()

    await page.getByText('megadrive', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    await page.getByText('screenshot', { exact: true }).click()
    await expect(screenshot).toHaveScreenshot('screenshot.png')
  })

  test('exit', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toBeAttached()

    await page.getByText('exit', { exact: true }).click()
    await expect(canvas).not.toBeAttached()
  })

  test('exit without removing the canvas', async ({ page }) => {
    const canvas = page.locator('#canvas')
    await expect(canvas).not.toBeAttached()

    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)
    await expect(canvas).toBeAttached()

    await page.getByText('exitWithoutRemovingCanvas', { exact: true }).click()
    await expect(canvas).toBeAttached()

    // Nothing that refers to the exited emulator is left on the canvas or the page, as it would keep the emulator and
    // the game alive for as long as the canvas is kept
    const leftovers = await canvas.evaluate((element) =>
      [
        [element, 'addEventListener'],
        [element, 'getContext'],
        [element.style, 'removeProperty'],
        [document, 'addEventListener'],
        [globalThis, 'addEventListener'],
      ]
        .filter(([target, key]) => Object.hasOwn(target as object, key as string))
        .map(([, key]) => key),
    )
    expect(leftovers).toEqual([])
  })

  test('save sram', async ({ page }) => {
    const canvas = page.locator('#canvas')

    async function pressAndWait(key: string, wait = 500) {
      await page.keyboard.press(key, { delay: 100 })
      await page.waitForTimeout(wait)
    }

    await page.getByText('launchROMSupportsSRAM', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1000)

    // create a new in-game save
    await pressAndWait('Enter')
    await pressAndWait('Enter')
    await pressAndWait('x')
    await pressAndWait('x')
    await pressAndWait('ShiftRight')
    await pressAndWait('ShiftRight')
    await pressAndWait('ShiftRight')
    await pressAndWait('Enter')

    await expect(canvas).toHaveScreenshot('save-sram.png')

    // export the in-game save file and exit
    await page.getByText('saveSRAM', { exact: true }).click()
    await page.waitForTimeout(500)
    await page.getByText('exit', { exact: true }).click()
    await page.waitForTimeout(500)
    await expect(canvas).not.toBeAttached()

    // launch the rom with the in-game save
    await page.getByText('launchSavedSRAM', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)

    await pressAndWait('Enter', 1000)
    await expect(canvas).toHaveScreenshot('save-sram.png')
  })

  test('set volume', async ({ page }) => {
    await launchWithTone(page)
    await expect.poll(() => getAmplitude(page)).toBeGreaterThan(0.01)
    const fullAmplitude = await getAmplitude(page)

    await page.getByText('setVolume0.5', { exact: true }).click()
    await expect.poll(async () => (await getAmplitude(page)) / fullAmplitude).toBeGreaterThan(0.45)
    await expect.poll(async () => (await getAmplitude(page)) / fullAmplitude).toBeLessThan(0.55)

    await page.getByText('setVolume0', { exact: true }).click()
    await expect.poll(() => getAmplitude(page)).toBe(0)

    await page.getByText('setVolume1', { exact: true }).click()
    await expect.poll(() => getAmplitude(page)).toBeGreaterThan(0.01)

    await page.getByText('exit', { exact: true }).click()
  })

  test('get status', async ({ page }) => {
    await page.getByText('nes', { exact: true }).click()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(500)

    for (const button of ['', 'pause', 'pause', 'resume', 'exit']) {
      if (button) {
        await page.getByText(button, { exact: true }).click()
      }
      await page.getByText('printStatus', { exact: true }).click()
      const msg = await page.waitForEvent('console')
      expect(msg.text()).toBe(
        {
          '': 'running',
          exit: 'terminated',
          pause: 'paused',
          resume: 'running',
        }[button],
      )
    }
  })
})
