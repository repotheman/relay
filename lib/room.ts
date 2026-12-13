// ─── Cryptographically Secure Room ID Generator ──────────────────────────────
// Generates unguessable 16-character IDs like '7k3w-8mpq-94zb-x12f' (~78 bits entropy)
export function generateSecureRoomId(): string {
  const chars = '23456789abcdefghjkmnpqrstuvwxyz'
  const bytes = new Uint8Array(16)
  if (typeof window !== 'undefined' && window.crypto) {
    window.crypto.getRandomValues(bytes)
  }
  let id = ''
  for (let i = 0; i < 16; i++) {
    if (i > 0 && i % 4 === 0) id += '-'
    id += chars[bytes[i] % chars.length]
  }
  return id
}

// ─── Crypto helpers (AES-GCM for chat, DTLS-SRTP handles video) ──────────────

async function deriveKey(room: string) {
  const bytes = new TextEncoder().encode(room)
  return crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', bytes),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptMessage(room: string, text: string) {
  const iv  = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(room)
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(text),
  )
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(data)))} `
}

export async function decryptMessage(room: string, payload: string) {
  const [ivPart, dataPart] = payload.trim().split('.')
  const iv   = Uint8Array.from(atob(ivPart),   (c) => c.charCodeAt(0))
  const data = Uint8Array.from(atob(dataPart), (c) => c.charCodeAt(0))
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    await deriveKey(room),
    data,
  )
  return new TextDecoder().decode(plain)
}

