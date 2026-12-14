import { test, expect } from '@playwright/test'

test('a peer leaving during negotiation does not report a stale call failure', async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const host = await context.newPage()
  await host.goto('/')
  await expect(host.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  const room = await host.locator('#room').inputValue()
  await host.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()

  const guest = await context.newPage()
  await guest.addInitScript(() => {
    let rejectDescription: (() => void) | undefined
    const original = RTCPeerConnection.prototype.setRemoteDescription
    RTCPeerConnection.prototype.setRemoteDescription = function (description) {
      if (description?.type !== 'offer') return Reflect.apply(original, this, [description]) as Promise<void>
      return new Promise<void>((_, reject) => {
        rejectDescription = () => reject(new Error('Peer closed'))
      })
    }
    Object.assign(window, {
      descriptionPending: () => !!rejectDescription,
      rejectPendingDescription: () => rejectDescription?.(),
    })
  })
  await guest.goto(`/?room=${room}`)
  await expect(guest.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await guest.getByRole('button', { name: /Join room/ }).click()
  await expect.poll(() => guest.evaluate(() => (window as unknown as { descriptionPending: () => boolean }).descriptionPending())).toBe(true)
  await host.getByRole('button', { name: 'Leave call' }).click()
  await expect(guest.getByText('Waiting for your partner…')).toBeVisible()
  await guest.evaluate(async () => {
    ;(window as unknown as { rejectPendingDescription: () => void }).rejectPendingDescription()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  await expect(guest.getByText('Could not establish the call. Retry the connection.')).toHaveCount(0)
  await context.close()
})

test('preview, waiting, call, partner departure and rejoin', async ({ browser }) => {
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const host = await context.newPage()
  await host.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
      value: async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 360
        return canvas.captureStream(5)
      },
    })
  })
  await host.goto('/')
  await expect(host.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await host.getByRole('button', { name: 'Start preview' }).click()
  await expect(host.getByRole('combobox', { name: 'Camera' })).toBeVisible()
  await host.getByRole('button', { name: 'Mute', exact: true }).click()
  await expect(host.getByRole('button', { name: 'Unmute', exact: true })).toBeVisible()
  const invite = await host.locator('input#room').inputValue()
  await host.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()

  const guest = await context.newPage()
  await guest.goto(`/?room=${invite}`)
  await expect(guest.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await guest.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText(/2 in call/)).toBeVisible()
  await expect(guest.getByText(/2 in call/)).toBeVisible()
  await expect(host.getByText('Signaling connected · connected')).toBeVisible({ timeout: 20_000 })
  await expect(guest.getByText('Signaling connected · connected')).toBeVisible({ timeout: 20_000 })
  await host.getByRole('button', { name: 'Share screen' }).click()
  await expect(host.getByRole('button', { name: 'Stop sharing screen' })).toBeVisible()
  await host.getByRole('button', { name: 'Stop sharing screen' }).click()
  await expect(host.getByRole('button', { name: 'Share screen' })).toBeVisible()
  await guest.getByRole('button', { name: 'Leave call' }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()
  await host.getByPlaceholder('Type an encrypted message...').fill('Hello')
  await host.getByRole('button', { name: 'Send message' }).click()
  await expect(host.getByText('Message not sent. Wait for your partner to connect and try again.')).toBeVisible()
  await host.getByRole('button', { name: 'Retry connection' }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()
  await guest.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText(/2 in call/)).toBeVisible()
  await context.close()
})

test('theme persists and mobile chat opens and closes', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, permissions: ['camera', 'microphone'] })
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  const before = await page.locator('html').getAttribute('data-relay-theme')
  await page.getByRole('button', { name: /Switch to .* mode/ }).click()
  const after = await page.locator('html').getAttribute('data-relay-theme')
  expect(after).not.toBe(before)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', after!)
  await page.getByRole('button', { name: /Join room/ }).click()
  await page.getByRole('button', { name: 'Open chat' }).click()
  await expect(page.getByRole('heading', { name: 'Room Chat' })).toBeVisible()
  await page.getByRole('button', { name: 'Close chat' }).click()
  await expect(page.getByRole('button', { name: 'Open chat' })).toBeVisible()
  await context.close()
})

test('permission denial still lets a user enter the waiting room', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) })
  })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Start preview' }).click()
  await expect(page.getByRole('status')).toContainText('Preview unavailable')
  await page.getByRole('button', { name: /Join room/ }).click()
  await expect(page.getByText('Waiting for your partner…')).toBeVisible()
  await expect(page.getByRole('status')).toContainText('Camera and microphone unavailable')
})

test('preview falls back to audio when no camera is available', async ({ page }) => {
  await page.addInitScript(() => {
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (constraints) => constraints?.video
      ? Promise.reject(new DOMException('No camera', 'NotFoundError'))
      : getUserMedia(constraints)
  })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await page.getByRole('button', { name: 'Start preview' }).click()
  await expect(page.getByRole('status')).toContainText('Camera unavailable')
  await expect(page.getByRole('combobox', { name: 'Microphone' })).toBeVisible()
  await page.getByRole('button', { name: /Join room/ }).click()
  await expect(page.getByText('Waiting for your partner…')).toBeVisible()
  await page.getByRole('button', { name: 'Leave call' }).click()
  await expect(page.getByRole('button', { name: 'Start preview' })).toBeEnabled()
})

test('a signaling interruption reconnects and restores the call', async ({ browser }) => {
  test.setTimeout(90_000)
  const hostContext = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const guestContext = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const host = await hostContext.newPage()
  await host.addInitScript(() => {
    const sockets: WebSocket[] = []
    const OriginalWebSocket = window.WebSocket
    class TrackedWebSocket extends OriginalWebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        sockets.push(this)
      }
    }
    window.WebSocket = TrackedWebSocket
    Object.assign(window, { closeTestSockets: () => sockets.forEach((socket) => socket.close()) })
  })
  await host.goto('/')
  await expect(host.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  const room = await host.locator('#room').inputValue()
  await host.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()
  const guest = await guestContext.newPage()
  await guest.goto(`/?room=${room}`)
  await expect(guest.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await guest.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Signaling connected · connected')).toBeVisible({ timeout: 20_000 })
  await hostContext.setOffline(true)
  await host.evaluate(() => (window as unknown as { closeTestSockets: () => void }).closeTestSockets())
  await expect(guest.getByText('Waiting for your partner…')).toBeVisible({ timeout: 30_000 })
  await hostContext.setOffline(false)
  await expect(host.getByText('Signaling connected · connected')).toBeVisible({ timeout: 35_000 })
  await expect(guest.getByText('Signaling connected · connected')).toBeVisible({ timeout: 35_000 })
  await hostContext.close()
  await guestContext.close()
})

test('a prolonged media disconnection triggers an ICE restart', async ({ browser }) => {
  test.setTimeout(90_000)
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] })
  const host = await context.newPage()
  await host.addInitScript(() => {
    const Original = window.RTCPeerConnection
    let forced = false
    let restarts = 0
    const connections: RTCPeerConnection[] = []
    class TrackedConnection extends Original {
      constructor(configuration?: RTCConfiguration) {
        super(configuration)
        connections.push(this)
      }
      get connectionState(): RTCPeerConnectionState {
        return forced ? 'disconnected' : super.connectionState
      }
      createOffer(options?: RTCOfferOptions): Promise<RTCSessionDescriptionInit>
      createOffer(success: RTCSessionDescriptionCallback, failure: RTCPeerConnectionErrorCallback, options?: RTCOfferOptions): Promise<void>
      createOffer(optionsOrSuccess?: RTCOfferOptions | RTCSessionDescriptionCallback, failure?: RTCPeerConnectionErrorCallback, legacyOptions?: RTCOfferOptions): Promise<RTCSessionDescriptionInit> | Promise<void> {
        const options = typeof optionsOrSuccess === 'function' ? legacyOptions : optionsOrSuccess
        if (options?.iceRestart) { restarts += 1; forced = false }
        if (typeof optionsOrSuccess === 'function') return super.createOffer(optionsOrSuccess, failure!, legacyOptions)
        return super.createOffer(optionsOrSuccess)
      }
    }
    window.RTCPeerConnection = TrackedConnection
    Object.assign(window, {
      simulateMediaDisconnect: () => { forced = true; connections[0].dispatchEvent(new Event('connectionstatechange')) },
      restartCount: () => restarts,
    })
  })
  await host.goto('/')
  await expect(host.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  const room = await host.locator('#room').inputValue()
  await host.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Waiting for your partner…')).toBeVisible()
  const guest = await context.newPage()
  await guest.goto(`/?room=${room}`)
  await expect(guest.locator('html')).toHaveAttribute('data-relay-theme', /^(light|dark)$/, { timeout: 30_000 })
  await guest.getByRole('button', { name: /Join room/ }).click()
  await expect(host.getByText('Signaling connected · connected')).toBeVisible({ timeout: 20_000 })
  await host.evaluate(() => (window as unknown as { simulateMediaDisconnect: () => void }).simulateMediaDisconnect())
  await expect(host.getByText('Signaling connected · reconnecting')).toBeVisible()
  await expect.poll(() => host.evaluate(() => (window as unknown as { restartCount: () => number }).restartCount()), { timeout: 15_000 }).toBe(1)
  await context.close()
})
