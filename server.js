const { createServer } = require('node:http')
const { createHmac, randomBytes } = require('node:crypto')
const next = require('next')
const { Server } = require('socket.io')

const dev = process.env.NODE_ENV !== 'production' && !process.argv.includes('--production')
const app = next({ dev })
const handle = app.getRequestHandler()
const port = Number(process.env.PORT) || 3000

function iceConfiguration() {
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
  const urls = (process.env.EXPRESSTURN_URLS || 'turn:free.expressturn.com:3478')
    .split(',').map((url) => url.trim()).filter((url) => /^turns?:/i.test(url))
  const secret = process.env.EXPRESSTURN_SECRET
  if (secret && urls.length) {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${randomBytes(12).toString('hex')}`
    const credential = createHmac('sha1', secret).update(username).digest('base64')
    iceServers.push({ urls, username, credential })
  } else if (process.env.EXPRESSTURN_USERNAME && process.env.EXPRESSTURN_PASSWORD && urls.length) {
    // Static client credentials are visible to participants. Prefer a shared secret.
    iceServers.push({ urls, username: process.env.EXPRESSTURN_USERNAME, credential: process.env.EXPRESSTURN_PASSWORD })
  }
  return iceServers
}

app.prepare().then(() => {
  const httpServer = createServer((req, res) => handle(req, res))
  const io = new Server(httpServer, {
    transports: ['websocket', 'polling'],
    maxHttpBufferSize: 100_000,
    allowRequest: (req, callback) => {
      try {
        callback(null, !req.headers.origin || new URL(req.headers.origin).host === req.headers.host)
      } catch {
        callback(null, false)
      }
    },
  })
  const users = new Map()

  io.on('connection', (socket) => {
    socket.on('join-room', (payload) => {
      if (users.has(socket.id) || !payload || typeof payload.roomId !== 'string') return
      const roomId = payload.roomId.trim().toLowerCase()
      if (!/^[a-z0-9-]{16,80}$/.test(roomId)) {
        socket.emit('room-error', 'Use a random room ID of at least 16 characters.')
        return
      }
      const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, 60) || 'Guest' : 'Guest'
      const members = io.sockets.adapter.rooms.get(roomId)
      if (members && members.size >= 2) {
        socket.emit('room-error', 'This room already has two participants.')
        return
      }
      socket.join(roomId)
      users.set(socket.id, { roomId, name })
      const peers = Array.from(members || [], (peerId) => ({ peerId, name: users.get(peerId)?.name || 'Peer' }))
        .filter((peer) => peer.peerId !== socket.id)
      socket.emit('existing-peers', peers, iceConfiguration())
      socket.to(roomId).emit('peer-joined', { peerId: socket.id, name })
    })

    socket.on('chat-message', (message) => {
      const user = users.get(socket.id)
      if (!user || !message || typeof message.ciphertext !== 'string' || message.ciphertext.length > 16000) return
      socket.to(user.roomId).emit('chat-message', { ciphertext: message.ciphertext, author: user.name, peerId: socket.id })
    })

    for (const event of ['webrtc-offer', 'webrtc-answer', 'webrtc-ice']) {
      socket.on(event, (data) => {
        const sender = users.get(socket.id)
        const target = typeof data?.targetId === 'string' && users.get(data.targetId)
        const field = event === 'webrtc-offer' ? 'offer' : event === 'webrtc-answer' ? 'answer' : 'candidate'
        if (!sender || !target || sender.roomId !== target.roomId || data.targetId === socket.id || !data[field] || typeof data[field] !== 'object') return
        io.to(data.targetId).emit(event, { peerId: socket.id, [field]: data[field], ...(event === 'webrtc-offer' ? { name: sender.name } : {}) })
      })
    }

    socket.on('disconnect', () => {
      const user = users.get(socket.id)
      users.delete(socket.id)
      if (user) socket.to(user.roomId).emit('peer-left', { peerId: socket.id })
    })
  })

  httpServer.listen(port, () => console.log(`relay running on http://localhost:${port}`))
})
