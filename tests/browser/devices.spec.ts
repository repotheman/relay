import { test, expect, chromium } from '@playwright/test'

test('selected devices are requested again after leaving, and prior tracks stop', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    const requests: MediaStreamConstraints[] = []
    const streams: MediaStream[] = []
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      requests.push(structuredClone(constraints!))
      const stream = await original({ video: !!constraints?.video, audio: !!constraints?.audio })
      streams.push(stream)
      return stream
    }
    navigator.mediaDevices.enumerateDevices = async () => [
      { deviceId: 'camera-selected', kind: 'videoinput', label: 'Selected camera', groupId: '', toJSON() { return {} } },
      { deviceId: 'microphone-selected', kind: 'audioinput', label: 'Selected microphone', groupId: '', toJSON() { return {} } },
    ] as MediaDeviceInfo[]
    Object.assign(window, { mediaRequests: () => requests, mediaTrackStates: () => streams.map((s) => s.getTracks().map((t) => t.readyState)) })
  })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Start preview' }).click()
  await expect(page.getByRole('combobox', { name: 'Camera' }).locator('option')).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Camera' }).selectOption('camera-selected')
  await expect(page.getByRole('combobox', { name: 'Microphone' })).toBeEnabled()
  await page.getByRole('combobox', { name: 'Microphone' }).selectOption('microphone-selected')
  await expect(page.getByRole('button', { name: /Join room/ })).toBeEnabled()
  const requestCount = await page.evaluate(() => (window as unknown as { mediaRequests: () => unknown[] }).mediaRequests().length)
  await page.getByRole('button', { name: /Join room/ }).click()
  await expect(page.getByText('Waiting for your partner…')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { mediaRequests: () => unknown[] }).mediaRequests().length)).toBe(requestCount)
  await page.getByRole('button', { name: 'Leave call' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { mediaTrackStates: () => string[][] }).mediaTrackStates().every((states) => states.every((state) => state === 'ended')))).toBe(true)
  await page.getByRole('button', { name: /Join room/ }).click()
  await expect(page.getByText('Waiting for your partner…')).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as unknown as { mediaRequests: () => MediaStreamConstraints[] }).mediaRequests().at(-1))).toEqual({
    video: { deviceId: { exact: 'camera-selected' } }, audio: { deviceId: { exact: 'microphone-selected' } },
  })
  await page.getByRole('button', { name: 'Leave call' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { mediaTrackStates: () => string[][] }).mediaTrackStates().every((states) => states.every((state) => state === 'ended')))).toBe(true)
})

test('browser-denied camera and microphone permissions permit joining without media', async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream'] })
  const context = await browser.newContext({ permissions: [] })
  await context.grantPermissions([], { origin: 'http://localhost:3200' })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Start preview' }).click()
  await expect(page.getByRole('status')).toContainText('Preview unavailable')
  await page.getByRole('button', { name: /Join room/ }).click()
  await expect(page.getByText('Waiting for your partner…')).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Camera and microphone unavailable')
  await context.close()
  await browser.close()
})

test('an audio-only participant connects and sends audio without a camera', async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const host = await context.newPage()
  await host.goto('/')
  await expect(host.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  const room = await host.locator('#room').inputValue()
  await host.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()
  const guest = await context.newPage()
  await guest.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (constraints) => constraints?.video
      ? Promise.reject(new DOMException('No camera', 'NotFoundError'))
      : original(constraints)
  })
  await guest.goto(`/?room=${room}`)
  await expect(guest.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await guest.getByRole('button', { name: /Join room/ }).click()
  await expect(guest.getByText('Signaling connected · connected')).toBeVisible({ timeout: 30_000 })
  await expect(host.getByText('Signaling connected · connected')).toBeVisible({ timeout: 30_000 })
  await expect(guest.getByRole('status')).toContainText('Camera unavailable')
  await expect.poll(() => host.locator('video').evaluateAll((videos) => videos.some((video) => {
    const stream = (video as HTMLVideoElement).srcObject
    return stream instanceof MediaStream && stream.getAudioTracks().length > 0 && stream.getVideoTracks().length === 0
  }))).toBe(true)
  await context.close()
})
