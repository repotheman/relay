import { test } from 'node:test'
import assert from 'node:assert/strict'
import { acquireMedia } from '../lib/media-devices'

test('uses selected devices and falls back to available media', async () => {
  const stream = {} as MediaStream
  const requests: MediaStreamConstraints[] = []
  const devices = {
    getUserMedia: async (constraints?: MediaStreamConstraints) => {
      requests.push(constraints!)
      if (constraints?.video) throw new Error('No camera')
      return stream
    },
  }
  const result = await acquireMedia(devices, 'camera-id', 'microphone-id')
  assert.equal(result.availability, 'audio-only')
  assert.equal(result.stream, stream)
  assert.deepEqual(requests, [
    { video: { deviceId: { exact: 'camera-id' } }, audio: { deviceId: { exact: 'microphone-id' } } },
    { video: { deviceId: { exact: 'camera-id' } }, audio: false },
    { video: false, audio: { deviceId: { exact: 'microphone-id' } } },
  ])
})

test('reports unsupported and denied media without throwing', async () => {
  assert.equal((await acquireMedia(undefined)).availability, 'unsupported')
  assert.equal((await acquireMedia({ getUserMedia: async () => { throw new Error('denied') } })).availability, 'unavailable')
})
