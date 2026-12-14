export type CallPhase = 'preparing' | 'joining' | 'waiting' | 'connecting' | 'connected' | 'reconnecting' | 'ended'
export type SignalingStatus = 'offline' | 'connecting' | 'connected'
export type MediaStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting'
type RoomStatus = 'not-joined' | 'joining' | 'waiting' | 'peer-present'

export type CallState = {
  phase: CallPhase
  signaling: SignalingStatus
  media: MediaStatus
  room: RoomStatus
  interrupted: boolean
}

export type CallEvent =
  | { type: 'join' | 'retry' | 'signaling-connected' | 'signaling-disconnected' | 'signaling-error' | 'peer-joined' | 'peer-left' | 'end' }
  | { type: 'room-joined'; hasPeer: boolean }
  | { type: 'media-changed'; status: Exclude<MediaStatus, 'idle'> }

export const initialCallState: CallState = {
  phase: 'preparing', signaling: 'offline', media: 'idle', room: 'not-joined', interrupted: false,
}

function withPhase(state: CallState): CallState {
  let phase: CallPhase
  if (state.room === 'joining') phase = state.interrupted ? 'reconnecting' : 'joining'
  else if (state.signaling !== 'connected') phase = 'reconnecting'
  else if (state.room === 'waiting') phase = 'waiting'
  else if (state.media === 'reconnecting') phase = 'reconnecting'
  else if (state.media === 'connected') phase = 'connected'
  else phase = 'connecting'
  return { ...state, phase }
}

export function callStateReducer(state: CallState, event: CallEvent): CallState {
  if (event.type === 'join') return withPhase({ ...initialCallState, signaling: 'connecting', room: 'joining' })
  if (event.type === 'retry') return withPhase({ ...state, signaling: 'connecting', media: 'idle', room: 'joining', interrupted: true })
  if (event.type === 'end') return { ...initialCallState, phase: 'ended' }
  if (state.phase === 'preparing' || state.phase === 'ended') return state

  switch (event.type) {
    case 'signaling-connected':
      return withPhase({ ...state, signaling: 'connected' })
    case 'signaling-disconnected':
    case 'signaling-error':
      return withPhase({ ...state, signaling: event.type === 'signaling-error' ? 'offline' : 'connecting', media: 'idle', room: 'joining', interrupted: true })
    case 'room-joined':
      if (state.room !== 'joining' || state.signaling !== 'connected') return state
      return withPhase({ ...state, room: event.hasPeer ? 'peer-present' : 'waiting', media: event.hasPeer ? 'connecting' : 'idle', interrupted: false })
    case 'peer-joined':
      if (state.room !== 'waiting' || state.signaling !== 'connected') return state
      return withPhase({ ...state, room: 'peer-present', media: 'connecting' })
    case 'peer-left':
      if (state.room !== 'peer-present' || state.signaling !== 'connected') return state
      return withPhase({ ...state, room: 'waiting', media: 'idle' })
    case 'media-changed':
      return state.room === 'peer-present' ? withPhase({ ...state, media: event.status }) : state
  }
}
