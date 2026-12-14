const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { once } = require('node:events')

test('development server does not log invite URLs', { timeout: 120000 }, async (t) => {
  const root = path.resolve(__dirname, '..')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-log-test-'))
  for (const entry of ['app', 'components', 'lib', 'public', 'server.js', 'package.json', 'tsconfig.json', 'next.config.mjs', 'postcss.config.mjs']) {
    fs.cpSync(path.join(root, entry), path.join(temp, entry), { recursive: true })
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), 'dir')
  const port = 31000 + Math.floor(Math.random() * 10000)
  const server = spawn(process.execPath, ['server.js'], {
    cwd: temp,
    env: { ...process.env, NODE_ENV: 'development', RELAY_TEST_WEBPACK: '1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  t.after(async () => {
    if (server.exitCode === null) {
      server.kill()
      await once(server, 'exit')
    }
    fs.rmSync(temp, { recursive: true, force: true })
  })
  let output = ''
  const started = new Promise((resolve, reject) => {
    server.stdout.on('data', (data) => {
      output += data.toString()
      if (output.includes('Relay listening')) resolve()
    })
    server.stderr.on('data', (data) => { output += data.toString() })
    server.once('exit', () => reject(new Error('Development server exited before starting')))
  })
  await started
  const room = 'private-room-logging-marker'
  const response = await fetch(`http://localhost:${port}/?room=${room}`)
  assert.equal(response.status, 200)
  await response.text()
  // Next's request log runs after the response has finished.
  await new Promise((resolve) => setTimeout(resolve, 250))
  assert.equal(output.includes(room), false, 'development logs must not include invite query parameters')
})
