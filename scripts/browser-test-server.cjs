// Run the browser-test server in a disposable project copy so Next.js does not
// rewrite the developer's tsconfig or next-env.d.ts, or contend for its lock.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const root = path.resolve(__dirname, '..')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-browser-test-'))
for (const entry of ['app', 'components', 'lib', 'public', 'server.js', 'package.json', 'tsconfig.json', 'next.config.mjs', 'postcss.config.mjs']) {
  fs.cpSync(path.join(root, entry), path.join(temp, entry), { recursive: true })
}
fs.symlinkSync(path.join(root, 'node_modules'), path.join(temp, 'node_modules'), 'dir')
const child = spawn(process.execPath, ['server.js'], {
  cwd: temp,
  env: { ...process.env, PORT: '3200', RELAY_TEST_WEBPACK: '1' },
  stdio: 'inherit',
})
let cleaning = false
function cleanup() {
  if (cleaning) return
  cleaning = true
  child.kill()
  fs.rmSync(temp, { recursive: true, force: true })
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { cleanup(); process.exit(0) })
child.on('exit', (code) => { cleanup(); process.exit(code ?? 1) })
