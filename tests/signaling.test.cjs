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
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), TURN_URLS: 'turn:turn.example.test:3478', TURN_SECRET: secret },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let serverOutput = ''
  server.stdout.on('data', (data) => { serverOutput += data.toString() })
  server.stderr.on('data', (data) => { serverOutput += data.toString() })
  t.after(() => server.kill())
  await new Promise((resolve, reject) => {
    let errorOutput = ''
    server.stderr.on('data', (data) => { errorOutput += data.toString() })
    const timer = setTimeout(() => reject(new Error('Server did not start')), 60000)
    server.stdout.on('data', (data) => { if (data.toString().includes('Relay listening')) { clearTimeout(timer); resolve() } })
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
  assert.deepEqual(turn.urls, ['turn:turn.example.test:3478'])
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

  // A disconnected participant releases the slot and is announced to its peer.
  const peerLeft = once(clients[0], 'peer-left')
  clients[1].disconnect()
  const [departure] = await peerLeft
  assert.ok(departure.peerId)
  const peerJoined = once(clients[0], 'peer-joined')
  const [remaining] = await join(clients[2], room)
  assert.equal(remaining.length, 1)
  assert.equal(remaining[0].peerId, clients[0].id)
  assert.equal((await peerJoined)[0].peerId, clients[2].id)

  // A new socket can rejoin after a disconnection and receives the current peers.
  const departedAgain = once(clients[0], 'peer-left')
  clients[2].disconnect()
  await departedAgain
  clients[1].connect()
  await once(clients[1], 'connect')
  const [rejoinedPeers] = await join(clients[1], room)
  assert.equal(rejoinedPeers.length, 1)
  assert.equal(rejoinedPeers[0].peerId, clients[0].id)

  const ciphertext = 'private-chat-ciphertext-marker'
  const candidate = 'candidate:privacy-marker 1 udp 1 192.0.2.24 4567 typ host'
  const receivedChat = once(clients[1], 'chat-message')
  const receivedIce = once(clients[1], 'webrtc-ice')
  clients[0].emit('chat-message', { ciphertext })
  clients[0].emit('webrtc-ice', { targetId: clients[1].id, candidate: { candidate } })
  await Promise.all([receivedChat, receivedIce])
  for (const sensitive of [room, secret, turn.username, turn.credential, 'turn.example.test', 'authorized', ciphertext, candidate, '192.0.2.24']) {
    assert.equal(serverOutput.includes(sensitive), false, 'server logs must not contain call or credential data')
  }
})
