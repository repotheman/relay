import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

for (const theme of ['light', 'dark'] as const) {
  for (const width of [375, 1280]) {
    test(`${theme} theme has no automatically detectable WCAG violations at ${width}px`, async ({ browser }) => {
      test.setTimeout(90_000)
      const context = await browser.newContext({ viewport: { width, height: 812 }, permissions: ['camera', 'microphone'] })
      await context.addInitScript((value) => localStorage.setItem('relay-theme', value), theme)
      const page = await context.newPage()
      await page.goto('/')
      await expect(page.locator('html')).toHaveAttribute('data-relay-theme', theme, { timeout: 30_000 })
      const scan = () => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const landing = await scan()
      expect(landing.violations, JSON.stringify(landing.violations, null, 2)).toEqual([])
      await page.getByRole('button', { name: 'Start preview' }).click()
      await expect(page.getByRole('combobox', { name: 'Camera' })).toBeVisible()
      const preview = await scan()
      expect(preview.violations, JSON.stringify(preview.violations, null, 2)).toEqual([])
      const room = await page.locator('#room').inputValue()
      await page.getByRole('button', { name: /Join room/ }).click()
      await expect(page.getByText('Waiting for your partner…')).toBeVisible()
      if (width < 1024) {
        const warning = await page.getByRole('status').boundingBox()
        const chatButton = await page.getByRole('button', { name: 'Open chat' }).boundingBox()
        if (warning && chatButton) expect(warning.y + warning.height).toBeLessThanOrEqual(chatButton.y)
        await page.getByRole('button', { name: 'Open chat' }).click()
      }
      const call = await scan()
      expect(call.violations, JSON.stringify(call.violations, null, 2)).toEqual([])
      if (width < 1024) await page.getByRole('button', { name: 'Close chat' }).click()
      const guest = await context.newPage()
      await guest.goto(`/?room=${room}`)
      await expect(guest.locator('html')).toHaveAttribute('data-relay-theme', theme, { timeout: 30_000 })
      await guest.getByRole('button', { name: /Join room/ }).click()
      await page.locator('video').nth(1).waitFor({ timeout: 30_000 })
      const connected = await scan()
      expect(connected.violations, JSON.stringify(connected.violations, null, 2)).toEqual([])
      await context.close()
    })
  }
}

test('theme control is operable by keyboard with visible focus', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/relay-mark.svg')
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  const button = page.getByRole('button', { name: /Switch to .* mode/ })
  const initial = await page.locator('html').getAttribute('data-relay-theme')
  await page.keyboard.press('Tab')
  await expect(button).toBeFocused()
  const outline = await button.evaluate((element) => getComputedStyle(element).outlineStyle)
  expect(outline).not.toBe('none')
  await page.keyboard.press('Enter')
  await expect(page.locator('html')).not.toHaveAttribute('data-relay-theme', initial!)
})
