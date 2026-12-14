// Fixed messages only: never accept exceptions, network data, or user input here.
const messages = {
  roomJoined: ['debug', 'Room joined'],
  peerJoined: ['debug', 'Peer joined'],
  handlingOffer: ['debug', 'Handling offer'],
  handlingAnswer: ['debug', 'Handling answer'],
  remoteTrack: ['debug', 'Remote media track received'],
  connectionNew: ['debug', 'Media connection: new'],
  connectionConnecting: ['debug', 'Media connection: connecting'],
  connectionConnected: ['debug', 'Media connection: connected'],
  connectionDisconnected: ['debug', 'Media connection: disconnected'],
  connectionFailed: ['debug', 'Media connection: failed'],
  connectionClosed: ['debug', 'Media connection: closed'],
  offerFailed: ['error', 'Failed to create offer'],
  offerHandlingFailed: ['error', 'Failed to handle offer'],
  answerHandlingFailed: ['error', 'Failed to set remote answer'],
  candidateFailed: ['warn', 'Could not apply an ICE candidate'],
  autoplayBlocked: ['warn', 'Autoplay blocked, tap required'],
  playbackFailed: ['warn', 'Playback failed'],
} as const

export function diagnostic(event: keyof typeof messages): void {
  if (!Object.hasOwn(messages, event)) return
  const entry = messages[event]
  const [level, message] = entry
  if (level === 'debug' && process.env.NODE_ENV === 'production') return
  console[level](`[Relay] ${message}`)
}

export function mediaConnectionDiagnostic(state: RTCPeerConnectionState): void {
  const events = {
    new: 'connectionNew', connecting: 'connectionConnecting', connected: 'connectionConnected',
    disconnected: 'connectionDisconnected', failed: 'connectionFailed', closed: 'connectionClosed',
  } as const
  diagnostic(events[state])
}
