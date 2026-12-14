import { test } from 'node:test'
import assert from 'node:assert/strict'
import { callStateReducer, initialCallState, type CallEvent } from '../lib/call-state'

test('models joining, waiting, connecting, connected, departure and ending', () => {
  let state = initialCallState
  const send = (event: CallEvent) => { state = callStateReducer(state, event); return state }
  assert.equal(state.phase, 'preparing')
  assert.deepEqual([send({ type: 'join' }).phase, state.signaling, state.media], ['joining', 'connecting', 'idle'])
  assert.equal(send({ type: 'signaling-connected' }).phase, 'joining')
  assert.equal(send({ type: 'room-joined', hasPeer: false }).phase, 'waiting')
  assert.deepEqual([send({ type: 'peer-joined' }).phase, state.media], ['connecting', 'connecting'])
  assert.deepEqual([send({ type: 'media-changed', status: 'connected' }).phase, state.signaling, state.media], ['connected', 'connected', 'connected'])
  assert.deepEqual([send({ type: 'peer-left' }).phase, state.media], ['waiting', 'idle'])
  assert.equal(send({ type: 'end' }).phase, 'ended')
  assert.equal(send({ type: 'media-changed', status: 'connected' }).phase, 'ended')
  assert.equal(send({ type: 'join' }).phase, 'joining')
})

test('tracks signaling and media recovery independently', () => {
  let state = initialCallState
  const send = (event: CallEvent) => { state = callStateReducer(state, event); return state }
  send({ type: 'join' })
  send({ type: 'signaling-connected' })
  send({ type: 'room-joined', hasPeer: true })
  send({ type: 'media-changed', status: 'connected' })
  assert.deepEqual([send({ type: 'media-changed', status: 'reconnecting' }).phase, state.signaling, state.media], ['reconnecting', 'connected', 'reconnecting'])
  assert.equal(send({ type: 'media-changed', status: 'connected' }).phase, 'connected')
  assert.deepEqual([send({ type: 'signaling-disconnected' }).phase, state.signaling, state.media], ['reconnecting', 'connecting', 'idle'])
  assert.equal(send({ type: 'peer-joined' }).phase, 'reconnecting')
  assert.equal(send({ type: 'room-joined', hasPeer: true }).phase, 'reconnecting')
  assert.equal(send({ type: 'signaling-connected' }).phase, 'reconnecting')
  assert.deepEqual([send({ type: 'room-joined', hasPeer: true }).phase, state.signaling, state.media], ['connecting', 'connected', 'connecting'])
  assert.equal(send({ type: 'media-changed', status: 'connected' }).phase, 'connected')
  assert.equal(send({ type: 'signaling-error' }).signaling, 'offline')
  assert.equal(send({ type: 'retry' }).phase, 'reconnecting')
  send({ type: 'signaling-connected' })
  assert.equal(send({ type: 'room-joined', hasPeer: false }).phase, 'waiting')
  assert.equal(send({ type: 'media-changed', status: 'connected' }).phase, 'waiting')
})
