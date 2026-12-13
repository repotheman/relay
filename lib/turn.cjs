const { createHmac, randomBytes } = require('node:crypto')

function iceConfiguration(env = process.env) {
  const iceServers = [{ urls: 'stun:stun.l.google.com:19302' }]
  const urls = (env.TURN_URLS || env.EXPRESSTURN_URLS || '')
    .split(',').map((url) => url.trim()).filter((url) => /^turns?:/i.test(url))
  const secret = env.TURN_SECRET || env.EXPRESSTURN_SECRET
  const username = env.TURN_USERNAME || env.EXPRESSTURN_USERNAME
  const password = env.TURN_PASSWORD || env.EXPRESSTURN_PASSWORD
  if (secret && urls.length) {
    const temporaryUsername = `${Math.floor(Date.now() / 1000) + 3600}:${randomBytes(12).toString('hex')}`
    const credential = createHmac('sha1', secret).update(temporaryUsername).digest('base64')
    iceServers.push({ urls, username: temporaryUsername, credential })
  } else if (username && password && urls.length) {
    // Static client credentials are visible to participants. Prefer a shared secret.
    iceServers.push({ urls, username, credential: password })
  }
  return iceServers
}

module.exports = { iceConfiguration }
