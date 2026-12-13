import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IceCandidateQueue } from '../lib/ice-candidates'

test('buffers candidates until their remote description and serializes application', async () => {
  const applied: string[] = []
  const queue = new IceCandidateQueue(async (candidate) => {
    await Promise.resolve()
    applied.push(candidate.candidate!)
  })
  await queue.add({ candidate: 'candidate:first', usernameFragment: 'old' })
  assert.deepEqual(applied, [])
  await queue.setRemoteDescription('v=0\r\na=ice-ufrag:old\r\n')
  assert.deepEqual(applied, ['candidate:first'])

  // A restart candidate can arrive before its new offer or answer.
  await queue.add({ candidate: 'candidate:restart', usernameFragment: 'new' })
  await queue.add({ candidate: 'candidate:old', usernameFragment: 'old' })
  assert.deepEqual(applied, ['candidate:first', 'candidate:old'])
  await queue.setRemoteDescription('v=0\r\na=ice-ufrag:new\r\n')
  assert.deepEqual(applied, ['candidate:first', 'candidate:old', 'candidate:restart'])
  queue.close()
  await queue.add({ candidate: 'candidate:late', usernameFragment: 'new' })
  assert.equal(applied.length, 3)
})

test('continues applying candidates after one is rejected', async () => {
  const applied: string[] = []
  const queue = new IceCandidateQueue(async (candidate) => {
    if (candidate.candidate === 'bad') throw new Error('bad candidate')
    applied.push(candidate.candidate!)
  })
  await queue.setRemoteDescription('v=0\r\na=ice-ufrag:current\r\n')
  await Promise.all([queue.add({ candidate: 'bad' }), queue.add({ candidate: 'good' })])
  assert.deepEqual(applied, ['good'])
})
