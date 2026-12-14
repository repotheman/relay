import { test } from 'node:test'
import assert from 'node:assert/strict'
import { diagnostic, mediaConnectionDiagnostic } from '../lib/diagnostics'

test('diagnostics use fixed messages and reserve verbose output for development', (t) => {
  const debug = t.mock.method(console, 'debug', () => {})
  const warn = t.mock.method(console, 'warn', () => {})
  const previous = process.env.NODE_ENV
  t.after(() => { if (previous === undefined) Reflect.deleteProperty(process.env, 'NODE_ENV'); else Reflect.set(process.env, 'NODE_ENV', previous) })

  Reflect.set(process.env, 'NODE_ENV', 'production')
  diagnostic('roomJoined')
  mediaConnectionDiagnostic('connected')
  diagnostic('candidateFailed')
  assert.equal(debug.mock.callCount(), 0)
  assert.deepEqual(warn.mock.calls[0].arguments, ['[Relay] Could not apply an ICE candidate'])

  Reflect.set(process.env, 'NODE_ENV', 'development')
  mediaConnectionDiagnostic('connected')
  assert.deepEqual(debug.mock.calls[0].arguments, ['[Relay] Media connection: connected'])
  // An unexpected runtime value must not be echoed or treated as a message.
  diagnostic('secret-room-id' as Parameters<typeof diagnostic>[0])
  diagnostic('__proto__' as Parameters<typeof diagnostic>[0])
  assert.equal(debug.mock.callCount(), 1)
  assert.equal(warn.mock.callCount(), 1)
})
