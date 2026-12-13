const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { createHmac } = require('node:crypto')
const { io } = require('socket.io-client')
const { once } = require('node:events')

test('room signaling is isolated and TURN credentials are short lived', { timeout: 90000 }, async (t) => {
  const port = 31000 + Math.floor(Math.random() * 10000)
  const secret = 'test-only-secret'
  const server = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), EXPRESSTURN_SECRET: secret },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(() => server.kill())
  await new Promise((resolve, reject) => {
    let errorOutput = ''
    server.stderr.on('data', (data) => { errorOutput += data.toString() })
    const timer = setTimeout(() => reject(new Error('Server did not start')), 60000)
    server.stdout.on('data', (data) => { if (data.toString().includes('relay running')) { clearTimeout(timer); resolve() } })
    server.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Server exited: ${code}: ${errorOutput}`)) })
  })
  const clients = Array.from({ length: 4 }, () => io(`http://localhost:${port}`, { transports: ['websocket'], forceNew: true }))
  t.after(() => clients.forEach((client) => client.disconnect()))
  await Promise.all(clients.map((client) => once(client, 'connect')))
  async function join(client, roomId) {
    const joined = once(client, 'existing-peers')
    client.emit('join-room', { roomId, name: 'Test' })
    return joined
  }
  const room = '2345-6789-abcd-efgh'
  const [, servers] = await join(clients[0], room)
  const turn = servers.find((item) => item.username)
  assert.ok(turn)
  assert.equal(turn.credential, createHmac('sha1', secret).update(turn.username).digest('base64'))
  assert.ok(Number(turn.username.split(':')[0]) > Date.now() / 1000)
  await join(clients[1], room)
  const full = once(clients[2], 'room-error')
  clients[2].emit('join-room', { roomId: room, name: 'Third' })
  assert.match((await full)[0], /two participants/)
  await join(clients[3], '9876-5432-fedc-hgfe')
  const received = []
  clients[1].on('webrtc-offer', (data) => received.push(data))
  clients[3].emit('webrtc-offer', { targetId: clients[1].id, offer: { type: 'offer', sdp: 'unauthorized' } })
  clients[0].emit('webrtc-offer', { targetId: clients[1].id, offer: { type: 'offer', sdp: 'authorized' } })
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(received.length, 1)
  assert.equal(received[0].offer.sdp, 'authorized')
})
