const { test } = require('node:test')
const assert = require('node:assert/strict')
const { iceConfiguration } = require('../lib/turn.cjs')

test('TURN supports provider-neutral and legacy static credentials', () => {
  const legacy = iceConfiguration({ EXPRESSTURN_URLS: 'turn:legacy:3478', EXPRESSTURN_USERNAME: 'user', EXPRESSTURN_PASSWORD: 'pass' })
  assert.deepEqual(legacy[1], { urls: ['turn:legacy:3478'], username: 'user', credential: 'pass' })
  const current = iceConfiguration({ TURN_URLS: ' turn:new:3478?transport=tcp, https://invalid, turns:secure:5349 ', TURN_USERNAME: 'new', TURN_PASSWORD: 'secret', EXPRESSTURN_URLS: 'turn:old:3478' })
  assert.deepEqual(current[1], { urls: ['turn:new:3478?transport=tcp', 'turns:secure:5349'], username: 'new', credential: 'secret' })
  assert.equal(iceConfiguration({ TURN_URLS: 'turn:unused', TURN_USERNAME: 'user' }).length, 1)
})
