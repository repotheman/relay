'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import Image from 'next/image'
import { generateSecureRoomId, encryptMessage, decryptMessage } from '@/lib/room'
import { LocalVideoView, RemoteVideoView } from '@/components/video-views'
import { ChatPanel, type ChatMessage } from '@/components/chat-panel'
import { usePeerConnections, type CallPhase } from '@/lib/use-peer-connections'
import { acquireMedia, type MediaAvailability } from '@/lib/media-devices'
import {
  ArrowLeftRight, Check, Copy, LayoutGrid, LockKeyhole, Maximize2,
  Mic, MicOff, MonitorUp, MonitorX, PhoneOff, RefreshCw,
  Users, Video, VideoOff, Wifi,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

function mediaNotice(availability: MediaAvailability, preview: boolean): string {
  if (availability === 'video-only') return 'Microphone unavailable. You can join with video only.'
  if (availability === 'audio-only') return 'Camera unavailable. You can join with audio only.'
  if (availability === 'unsupported') return 'Camera access is unavailable. Open this site over HTTPS (or localhost) in a supported browser.'
  if (availability === 'unavailable') return preview
    ? 'Preview unavailable. Check camera and microphone permissions, or join without a preview.'
    : 'Camera and microphone unavailable. Check browser permissions and rejoin to retry.'
  return ''
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Page() {
  const [mounted,        setMounted]        = useState(false)
  const [theme,          setTheme]          = useState<'light' | 'dark'>('dark')
  const [origin,         setOrigin]         = useState('')
  const [joined,         setJoined]         = useState(false)
  const [name,           setName]           = useState('Alex Morgan')
  const [room,           setRoom]           = useState('')
  const [isFromInvite,   setIsFromInvite]   = useState(false)
  const [copied,         setCopied]         = useState(false)
  const [muted,          setMuted]          = useState(false)
  const [cameraOff,      setCameraOff]      = useState(false)
  const [sharing,        setSharing]        = useState(false)
  const [shareError,     setShareError]     = useState('')
  const [mediaError,     setMediaError]     = useState('')
  const [turnWarning,    setTurnWarning]    = useState('')
  const [shareAudioNotice, setShareAudioNotice] = useState('')
  const [chatOpen,       setChatOpen]       = useState(false)
  const [draft,          setDraft]          = useState('')
  const [messages,       setMessages]       = useState<ChatMessage[]>([])
  const [status,         setStatus]         = useState<'offline' | 'connecting' | 'connected'>('offline')
  const [callPhase,      setCallPhase]      = useState<CallPhase>('preparing')
  const [localStream,    setLocalStream]    = useState<MediaStream | null>(null)
  const [previewBusy,    setPreviewBusy]    = useState(false)
  const [devices,        setDevices]        = useState<MediaDeviceInfo[]>([])
  const [cameraId,       setCameraId]       = useState('')
  const [microphoneId,   setMicrophoneId]   = useState('')
  const [layout,         setLayout]         = useState<'pip' | 'split'>('pip')
  const [isSwapped,      setIsSwapped]      = useState(false)

  const socketRef       = useRef<Socket | null>(null)
  const iceServersRef   = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }])
  const streamRef       = useRef<MediaStream | null>(null)
  const screenRef       = useRef<MediaStream | null>(null)
  const audioMixRef     = useRef<{ context: AudioContext; track: MediaStreamTrack } | null>(null)
  const presentPeersRef   = useRef<Set<string>>(new Set())
  const connectionEpochRef = useRef(0)
  const previewEpochRef = useRef(0)
  // Promise that resolves once getUserMedia has finished (success or failure)
  const streamReadyRef  = useRef<Promise<MediaStream | null>>(Promise.resolve(null))
  const { remotePeers, peersRef, removePeer, candidateQueue, createPeerConnection, clearPeerConnections } = usePeerConnections({
    socketRef, iceServersRef, streamRef, screenRef, audioMixRef, setCallPhase, setMediaError,
  })

  // Detect room from query parameter (e.g. ?room=xyz) or generate a strong ID
  // The initial server render intentionally has no access to the URL or browser preferences.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setMounted(true)
    const savedTheme = localStorage.getItem('relay-theme')
    const initialTheme = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    setTheme(initialTheme)
    document.documentElement.dataset.relayTheme = initialTheme
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin)
      const params = new URLSearchParams(window.location.search)
      const queryRoom = params.get('room')
      if (queryRoom) {
        setRoom(queryRoom.trim().toLowerCase())
        setIsFromInvite(true)
      } else {
        setRoom(generateSecureRoomId())
      }
    }
  }, [])
  /* eslint-enable react-hooks/set-state-in-effect */

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    document.documentElement.dataset.relayTheme = next
    localStorage.setItem('relay-theme', next)
  }

  function refreshRoomId() {
    const newId = generateSecureRoomId()
    setRoom(newId)
    setIsFromInvite(false)
  }

  const inviteUrl = useMemo(
    () => (origin && room ? `${origin}?room=${room}` : ''),
    [origin, room],
  )

  // Global cleanup on unmount
  useEffect(() => () => {
    previewEpochRef.current += 1
    socketRef.current?.disconnect()
    screenRef.current?.getTracks().forEach((t) => t.stop())
    audioMixRef.current?.track.stop()
    void audioMixRef.current?.context.close()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    clearPeerConnections(false)
  }, [clearPeerConnections])

  // ── Join / leave ────────────────────────────────────────────────────────────

  async function startPreview(videoId = cameraId, audioId = microphoneId) {
    if (previewBusy) return
    const epoch = ++previewEpochRef.current
    setPreviewBusy(true)
    setMediaError('')
    try {
      const { stream, availability } = await acquireMedia(navigator.mediaDevices, videoId, audioId)
      if (previewEpochRef.current !== epoch) {
        stream?.getTracks().forEach((track) => track.stop())
        return
      }
      setMediaError(mediaNotice(availability, true))
      if (!stream) return
      stream.getAudioTracks().forEach((track) => { track.enabled = !muted })
      stream.getVideoTracks().forEach((track) => { track.enabled = !cameraOff })
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = stream
      setLocalStream(stream)
      try { setDevices(await navigator.mediaDevices.enumerateDevices()) } catch { setDevices([]) }
    } catch {
      setMediaError('Preview unavailable. Check camera and microphone permissions, or join without a preview.')
    } finally {
      setPreviewBusy(false)
    }
  }

  function joinRoom(event: React.FormEvent) {
    event.preventDefault()
    const cleanRoom = room.trim() || generateSecureRoomId()
    const cleanName = name.trim() || 'Guest'
    setRoom(cleanRoom)
    setJoined(true)
    setStatus('connecting')
    setCallPhase('joining')

    const socket = io({ transports: ['websocket', 'polling'] })
    socketRef.current = socket

    // Kick off camera/mic access
    let streamResolve!: (s: MediaStream | null) => void
    streamReadyRef.current = new Promise((res) => { streamResolve = res })
    setMediaError('')
    const mediaDevices = navigator.mediaDevices
    if (streamRef.current) {
      streamResolve(streamRef.current)
    } else {
      void (async () => {
        const { stream, availability } = await acquireMedia(mediaDevices)
        if (socketRef.current !== socket) {
          stream?.getTracks().forEach((track) => track.stop())
          streamResolve(null)
          return
        }
        const notice = mediaNotice(availability, false)
        if (notice) setMediaError(notice)
        stream?.getAudioTracks().forEach((track) => { track.enabled = !muted })
        stream?.getVideoTracks().forEach((track) => { track.enabled = !cameraOff })
        streamRef.current = stream
        setLocalStream(stream)
        streamResolve(stream)
      })()
    }

    const onConnected = () => {
      setStatus('connected')
      socket.emit('join-room', { roomId: cleanRoom, name: cleanName })
    }

    if (socket.connected) {
      onConnected()
    } else {
      socket.on('connect', onConnected)
    }
    socket.on('disconnect', () => {
      connectionEpochRef.current += 1
      presentPeersRef.current.clear()
      setStatus('connecting')
      setCallPhase('reconnecting')
      clearPeerConnections()
      setMediaError('Connection interrupted. Trying to reconnect…')
    })
    socket.on('connect_error', () => {
      setStatus('offline')
      setCallPhase('reconnecting')
      setMediaError('Unable to reach Relay. Check your connection; we will keep trying.')
    })
    socket.on('room-error', (message: string) => {
      setMediaError(message)
      setStatus('offline')
      setCallPhase('ended')
    })

    // ── Chat ──
    socket.on('chat-message', async ({ ciphertext, author }: { ciphertext: string; author: string }) => {
      try {
        const text = await decryptMessage(cleanRoom, ciphertext)
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        setMessages((curr) => [...curr, { id: crypto.randomUUID(), author, text, mine: false, time }])
      } catch {
        // Silently ignore
      }
    })

    // ── Peers already present in the room ──
    socket.on('existing-peers', async (peers: Array<{ peerId: string; name: string }>, iceServers: RTCIceServer[]) => {
      setCallPhase(peers.length ? 'connecting' : 'waiting')
      const epoch = connectionEpochRef.current
      peers.forEach(({ peerId }) => presentPeersRef.current.add(peerId))
      setMediaError((current) => current === 'Reconnecting…' || current.startsWith('Connection interrupted.') || current.startsWith('Unable to reach Relay.') ? '' : current)
      if (Array.isArray(iceServers)) {
        iceServersRef.current = iceServers
        setTurnWarning(iceServers.some((server) => (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) => /^turns?:/.test(url)))
          ? '' : 'TURN is not configured on the server. Calls across different networks may fail.')
      }
      if (process.env.NODE_ENV !== 'production') console.debug('[WebRTC] Room joined')
      await streamReadyRef.current
      for (const { peerId, name: peerName } of peers) {
        if (socketRef.current === socket && socket.connected && connectionEpochRef.current === epoch && presentPeersRef.current.has(peerId)) createPeerConnection(peerId, peerName)
      }
    })

    // ── A new peer entered the room after us → we send offer ──
    socket.on('peer-joined', async ({ peerId, name: peerName }: { peerId: string; name: string }) => {
      setCallPhase('connecting')
      if (process.env.NODE_ENV !== 'production') console.debug('[WebRTC] Peer joined')
      const epoch = connectionEpochRef.current
      presentPeersRef.current.add(peerId)
      await streamReadyRef.current
      if (socketRef.current !== socket || !socket.connected || connectionEpochRef.current !== epoch || !presentPeersRef.current.has(peerId)) return
      const pc = createPeerConnection(peerId, peerName, true)
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        })
        await pc.setLocalDescription(offer)
        if (peersRef.current.get(peerId) === pc) socket.emit('webrtc-offer', { targetId: peerId, offer, name: cleanName })
      } catch {
        console.error('[WebRTC] Failed to create offer')
        setMediaError('Could not start the call. Retry the connection.')
      }
    })

    // ── We received an offer → set remote, drain ICE, send answer ──
    socket.on('webrtc-offer', async ({
      peerId, offer, name: peerName,
    }: { peerId: string; offer: RTCSessionDescriptionInit; name: string }) => {
      if (process.env.NODE_ENV !== 'production') console.debug('[WebRTC] Handling offer')
      const epoch = connectionEpochRef.current
      await streamReadyRef.current
      if (socketRef.current !== socket || !socket.connected || connectionEpochRef.current !== epoch || !presentPeersRef.current.has(peerId)) return
      const pc = createPeerConnection(peerId, peerName ?? 'Peer')
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer))
        await candidateQueue(peerId).setRemoteDescription(offer.sdp || '')
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        if (peersRef.current.get(peerId) === pc) socket.emit('webrtc-answer', { targetId: peerId, answer })
      } catch {
        console.error('[WebRTC] Failed to handle offer')
        setMediaError('Could not establish the call. Retry the connection.')
      }
    })

    // ── We received an answer → set remote, drain ICE ──
    socket.on('webrtc-answer', async ({ peerId, answer }: { peerId: string; answer: RTCSessionDescriptionInit }) => {
      if (process.env.NODE_ENV !== 'production') console.debug('[WebRTC] Handling answer')
      const pc = peersRef.current.get(peerId)
      if (pc) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(answer))
          await candidateQueue(peerId).setRemoteDescription(answer.sdp || '')
        } catch {
          console.error('[WebRTC] Failed to set remote answer')
          setMediaError('Could not establish the call. Retry the connection.')
        }
      }
    })

    // ── Trickle ICE candidates (with queueing if remoteDescription not ready) ──
    socket.on('webrtc-ice', async ({ peerId, candidate }: { peerId: string; candidate: RTCIceCandidateInit }) => {
      // Empty candidates mark the end of gathering and aren't needed for trickle ICE.
      if (!candidate?.candidate || !presentPeersRef.current.has(peerId)) return
      await candidateQueue(peerId).add(candidate)
    })

    // ── Peer left ──
    socket.on('peer-left', ({ peerId }: { peerId: string }) => {
      setCallPhase('waiting')
      presentPeersRef.current.delete(peerId)
      removePeer(peerId)
    })
  }

  function leaveRoom() {
    previewEpochRef.current += 1
    connectionEpochRef.current += 1
    presentPeersRef.current.clear()
    socketRef.current?.disconnect()
    socketRef.current = null
    screenRef.current?.getTracks().forEach((t) => t.stop())
    screenRef.current = null
    audioMixRef.current?.track.stop()
    void audioMixRef.current?.context.close()
    audioMixRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    clearPeerConnections()
    setLocalStream(null)
    setSharing(false)
    setShareError('')
    setMediaError('')
    setTurnWarning('')
    setShareAudioNotice('')
    setMuted(false)
    setCameraOff(false)
    setIsSwapped(false)
    setJoined(false)
    setStatus('offline')
    setCallPhase('ended')
    setMessages([])
  }

  function retryConnection() {
    const socket = socketRef.current
    if (!socket) return
    setMediaError('Reconnecting…')
    socket.disconnect()
    socket.connect()
  }

  // ── Chat send ────────────────────────────────────────────────────────────────

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    if (!socketRef.current?.connected || remotePeers.size === 0) {
      setMediaError('Message not sent. Wait for your partner to connect and try again.')
      return
    }
    try {
      const ciphertext = await encryptMessage(room, text)
      const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      socketRef.current.emit('chat-message', { ciphertext })
      setMessages((curr) => [...curr, { id: crypto.randomUUID(), author: 'You', text, mine: true, time }])
      setDraft('')
    } catch {
      setMediaError('Message could not be encrypted. Please try again.')
    }
  }

  // ── Media controls ───────────────────────────────────────────────────────────

  async function stopSharing() {
    const screen = screenRef.current
    if (!screen) return
    screenRef.current = null
    const camera = streamRef.current?.getVideoTracks()[0]
    const microphone = streamRef.current?.getAudioTracks()[0]
    const mix = audioMixRef.current
    audioMixRef.current = null
    await Promise.allSettled(Array.from(peersRef.current.values(), (pc) => {
      const video = pc.getSenders().find((s) => s.track?.kind === 'video')
      const audio = pc.getSenders().find((s) => s.track?.kind === 'audio')
      return Promise.all([video?.replaceTrack(camera || null), mix && audio?.replaceTrack(microphone || null)])
    }))
    mix?.track.stop()
    if (mix) void mix.context.close()
    screen.getTracks().forEach((track) => track.stop())
    setLocalStream(streamRef.current)
    setSharing(false)
    setShareAudioNotice('')
  }

  async function toggleScreenShare() {
    if (screenRef.current) {
      await stopSharing()
      return
    }
    if (!navigator.mediaDevices?.getDisplayMedia || !streamRef.current?.getVideoTracks().length) {
      setShareError('Screen sharing requires a supported browser and an active camera.')
      return
    }
    setShareError('')
    setShareAudioNotice('')
    const socket = socketRef.current
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      if (!socket || socketRef.current !== socket) {
        screen.getTracks().forEach((track) => track.stop())
        return
      }
      const track = screen.getVideoTracks()[0]
      screenRef.current = screen
      track.onended = () => { void stopSharing() }
      const screenAudio = screen.getAudioTracks()[0]
      const microphone = streamRef.current?.getAudioTracks()[0]
      if (screenAudio && microphone) {
        const context = new AudioContext()
        const destination = context.createMediaStreamDestination()
        context.createMediaStreamSource(new MediaStream([microphone])).connect(destination)
        context.createMediaStreamSource(new MediaStream([screenAudio])).connect(destination)
        audioMixRef.current = { context, track: destination.stream.getAudioTracks()[0] }
        await context.resume()
      } else if (!screenAudio) {
        setShareAudioNotice('No tab audio was shared. Select a tab and enable audio in the browser picker.')
      } else {
        setShareAudioNotice('Tab audio requires an active microphone connection.')
      }
      if (screenRef.current !== screen) return
      const results = await Promise.allSettled(Array.from(peersRef.current.values(), (pc) => {
        const video = pc.getSenders().find((s) => s.track?.kind === 'video')
        const audio = pc.getSenders().find((s) => s.track?.kind === 'audio')
        if (!video || (audioMixRef.current && !audio)) return Promise.reject(new Error('Missing media sender'))
        return Promise.all([video.replaceTrack(track), audioMixRef.current && audio?.replaceTrack(audioMixRef.current.track)])
      }))
      if (screenRef.current !== screen) return
      if (results.some((result) => result.status === 'rejected')) {
        await stopSharing()
        setShareError('Could not share your screen with every participant. Please try again.')
        return
      }
      setLocalStream(screen)
      setSharing(true)
    } catch (err) {
      if (screenRef.current) await stopSharing()
      if (err instanceof DOMException && err.name === 'NotAllowedError') return
      setShareError('Could not start screen sharing. Please try again.')
    }
  }

  function toggleMic() {
    const next = !muted
    streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = !next })
    setMuted(next)
  }

  function toggleCamera() {
    const next = !cameraOff
    streamRef.current?.getVideoTracks().forEach((t) => { t.enabled = !next })
    setCameraOff(next)
  }

  async function copyInvite() {
    if (!inviteUrl) return
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(inviteUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    } catch {
      setMediaError('Could not copy the invite link. Select and copy it manually.')
    }
  }

  const remoteCount = remotePeers.size
  const primaryPeer = remoteCount > 0 ? Array.from(remotePeers.values())[0] : null

  // ─── Landing page ─────────────────────────────────────────────────────────────

  if (!joined) return (
    <main className="relay-landing min-h-screen bg-[#0a0d12] px-4 py-5 text-white sm:px-6 sm:py-7">
      <div className="mx-auto flex min-h-[calc(100vh-56px)] max-w-6xl flex-col">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="relative size-9 overflow-hidden rounded-xl bg-black">
              <Image src="/logo.png" alt="" width={1536} height={1024} className="absolute max-w-none w-[150px] left-1/2 top-1/2 -translate-x-1/2 -translate-y-[44%]" />
            </div>
            <b className="text-lg">relay<span className="text-[#f5f3ef]">.</span></b>
          </div>
          <button type="button" onClick={toggleTheme} className="rounded-lg border border-white/20 px-3 py-2 text-sm" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
        </header>

        <section className="grid min-w-0 flex-1 items-center gap-10 py-10 sm:gap-16 sm:py-14 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="min-w-0">
            <div className="relay-intro-badge mb-7 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.03] px-3 py-1.5 text-xs text-[#aab3bf]">
              <span className="size-1.5 rounded-full bg-[#f5f3ef]" /> Private rooms, built for humans
            </div>
            <h1 className="text-5xl font-semibold leading-none tracking-[-.05em] sm:text-7xl">
              Connection,<br />
              <span className="text-[#f5f3ef]">uninterrupted.</span>
            </h1>
            <p className="mt-7 max-w-md leading-7 text-[#8d96a3]">
              Peer-to-peer video and encrypted chat. Share a link, join the room, and get to work.
            </p>
            <div className="mt-10 flex gap-6 text-sm text-[#aab3bf]">
              <span className="flex items-center gap-2"><Wifi className="size-4 text-[#f5f3ef]" /> Peer-to-peer</span>
              <span className="flex items-center gap-2"><LockKeyhole className="size-4 text-[#f5f3ef]" /> Encrypted</span>
            </div>
          </div>

          <form onSubmit={joinRoom} className="min-w-0 rounded-3xl border border-white/10 bg-[#11161d] p-5 shadow-2xl sm:p-8">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-[.18em] text-[#f5f3ef]">Start a call</p>
              {isFromInvite && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#f5f3ef]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#f5f3ef]">
                  <Check className="size-3" /> Invite link loaded
                </span>
              )}
            </div>
            <h2 className="mt-3 text-2xl font-semibold">Your room is ready.</h2>

            <div className="mt-5 h-40 overflow-hidden rounded-xl bg-[#131920]">
              {localStream ? <LocalVideoView stream={localStream} cameraOff={cameraOff} name={name || 'Guest'} /> : (
                <div className="flex h-full items-center justify-center text-sm text-[#aab3bf]">Preview your camera before joining</div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              <button type="button" onClick={() => void startPreview()} disabled={previewBusy || !!localStream} className="rounded-lg border border-white/20 px-3 py-2 disabled:opacity-50">{previewBusy ? 'Starting…' : 'Start preview'}</button>
              <button type="button" onClick={toggleMic} aria-pressed={muted} className="rounded-lg border border-white/20 px-3 py-2">{muted ? 'Unmute' : 'Mute'}</button>
              <button type="button" onClick={toggleCamera} aria-pressed={cameraOff} className="rounded-lg border border-white/20 px-3 py-2">{cameraOff ? 'Turn camera on' : 'Turn camera off'}</button>
            </div>
            {mediaError && <p role="status" className="mt-3 text-sm text-amber-300">{mediaError}</p>}
            {localStream && <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <label className="text-xs">Camera<select value={cameraId} disabled={previewBusy} onChange={(event) => { const id = event.target.value; setCameraId(id); void startPreview(id, microphoneId) }} className="mt-1 w-full rounded-lg bg-[#0b0f14] p-2 text-sm text-white"><option value="">Default camera</option>{devices.filter((device) => device.kind === 'videoinput').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}</select></label>
              <label className="text-xs">Microphone<select value={microphoneId} disabled={previewBusy} onChange={(event) => { const id = event.target.value; setMicrophoneId(id); void startPreview(cameraId, id) }} className="mt-1 w-full rounded-lg bg-[#0b0f14] p-2 text-sm text-white"><option value="">Default microphone</option>{devices.filter((device) => device.kind === 'audioinput').map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}</select></label>
            </div>}

            <label className="mt-6 block text-sm text-[#b8c0ca]" htmlFor="name">Your name</label>
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-[#0b0f14] px-4 text-sm outline-none focus:border-[#f5f3ef]"
              placeholder="e.g. Alex"
            />

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <label className="block text-sm text-[#b8c0ca]" htmlFor="room">
                Room ID <span className="text-xs text-[#68727e]">(acts as encryption key)</span>
              </label>
              <button
                type="button"
                onClick={refreshRoomId}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f5f3ef] hover:underline"
                title="Generate new secure random ID"
              >
                <RefreshCw className="size-3" /> New random ID
              </button>
            </div>
            <input
              id="room"
              suppressHydrationWarning
              value={room}
              onChange={(e) => {
                setRoom(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase())
                setIsFromInvite(false)
              }}
              className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-[#0b0f14] px-4 font-mono text-sm tracking-wide text-[#f5f3ef] outline-none focus:border-[#f5f3ef]"
              placeholder="e.g. 7k3w-8mpq-94zb-x12f"
            />

            {/* Shareable Invite Link Card */}
            <div className="mt-4 rounded-xl border border-white/10 bg-[#0b0f14] p-3">
              <div className="flex items-center justify-between text-xs text-[#8d96a3]">
                <span>Shareable invite link</span>
                <button
                  type="button"
                  onClick={copyInvite}
                  disabled={!mounted || !inviteUrl}
                  className="inline-flex items-center gap-1 font-medium text-[#f5f3ef] hover:underline disabled:opacity-50"
                >
                  {copied ? (
                    <>
                      <Check className="size-3 text-[#f5f3ef]" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" /> Copy link
                    </>
                  )}
                </button>
              </div>
              <div className="mt-1.5 truncate font-mono text-xs text-[#e1e7ef] select-all">
                {mounted && inviteUrl ? inviteUrl : 'Generating secure invite link…'}
              </div>
            </div>

            <button disabled={previewBusy} className="mt-6 h-12 w-full rounded-xl bg-[#f5f3ef] font-semibold text-[#0a0d12] transition-colors hover:bg-[#ffffff] disabled:opacity-50">
              Join room <span aria-hidden>→</span>
            </button>
            <p className="mt-4 text-center text-xs text-[#68727e]">
              Share the invite link with your partner. Keep the link private.
            </p>
          </form>
        </section>
      </div>
    </main>
  )

  // ─── In-call page ─────────────────────────────────────────────────────────────

  return (
    <main className="relay-call min-h-screen bg-[#090c10] text-white">
      <header className="flex h-16 items-center justify-between border-b border-white/10 px-5 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="relative size-8 overflow-hidden rounded-lg bg-black">
            <Image src="/logo.png" alt="" width={1536} height={1024} className="absolute max-w-none w-[134px] left-1/2 top-1/2 -translate-x-1/2 -translate-y-[44%]" />
          </div>
          <b>relay<span className="text-[#f5f3ef]">.</span></b>
          <span suppressHydrationWarning className="hidden rounded-md bg-white/[.05] px-2.5 py-1 font-mono text-xs text-[#9ca6b3] sm:block">{room}</span>
        </div>

        <div className="flex items-center gap-3">
          <button type="button" onClick={toggleTheme} className="rounded-lg border border-white/20 px-3 py-2 text-xs" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}>{theme === 'dark' ? 'Light' : 'Dark'}</button>
          {remoteCount > 0 && (
            <span className="hidden items-center gap-1.5 text-xs text-[#8d96a3] sm:flex">
              <Users className="size-4 text-[#f5f3ef]" />{remoteCount + 1} in call
            </span>
          )}
          <span className="hidden items-center gap-2 text-xs text-[#8d96a3] sm:flex">
            <span className={`size-1.5 rounded-full ${status === 'connected' ? 'bg-[#f5f3ef]' : 'bg-amber-400'}`} />
            {status === 'connected' ? `Signaling connected · ${callPhase}` : status === 'connecting' ? 'Signaling reconnecting' : 'Signaling offline'}
          </span>
          <button
            onClick={copyInvite}
            className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
              copied
                ? 'border-[#f5f3ef] bg-[#f5f3ef]/10 text-[#f5f3ef]'
                : 'border-white/10 text-[#b8c0ca] hover:bg-white/[.05]'
            }`}
          >
            {copied ? (
              <>
                <Check className="mr-1.5 inline size-3.5 text-[#f5f3ef]" />
                Copied!
              </>
            ) : (
              <>
                <Copy className="mr-1.5 inline size-3.5" />
                Invite
              </>
            )}
          </button>
        </div>
      </header>

      <section className="relative mx-auto grid h-[calc(100dvh-64px)] min-h-[280px] max-w-[1440px] gap-3 p-2 sm:p-4 lg:grid-cols-[minmax(0,1fr)_360px]">

        {/* ── Video stage ── */}
        <div className="relative h-full w-full overflow-hidden rounded-2xl border border-white/10 bg-[#131920]">
          {remoteCount === 0 || !primaryPeer ? (
            /* Solo view (waiting for partner) */
            <>
              <LocalVideoView stream={localStream} cameraOff={cameraOff && !sharing} name={name} />
              <div className="absolute top-4 right-4 z-10 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/60 backdrop-blur-md px-3.5 py-1.5 text-xs text-[#aab3bf]">
                <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
                {callPhase === 'waiting' ? 'Waiting for your partner…' : callPhase === 'ended' ? 'Could not join the room' : callPhase === 'reconnecting' ? 'Reconnecting…' : 'Joining room…'}
              </div>
            </>
          ) : layout === 'pip' ? (
            /* Picture-in-Picture / Spotlight view (Popular apps style) */
            <>
              {/* Main Fullscreen Video */}
              <div className="size-full">
                {!isSwapped ? (
                  <RemoteVideoView stream={primaryPeer.stream} name={primaryPeer.name} />
                ) : (
                  <LocalVideoView stream={localStream} cameraOff={cameraOff && !sharing} name={name} />
                )}
              </div>

              {/* Floating PiP window (Click to swap) */}
              <button
                type="button"
                onClick={() => setIsSwapped((s) => !s)}
                title="Click to swap main and corner view"
                className="group absolute top-3 right-3 z-20 h-28 w-24 sm:h-38 sm:w-56 md:h-44 md:w-64 rounded-2xl overflow-hidden border-2 border-white/20 shadow-2xl bg-[#0b0f14] transition-all duration-200 hover:scale-[1.03] hover:border-[#f5f3ef]/80 text-left focus:outline-none"
              >
                {!isSwapped ? (
                  <LocalVideoView stream={localStream} cameraOff={cameraOff && !sharing} name={name} isSmall />
                ) : (
                  <RemoteVideoView stream={primaryPeer.stream} name={primaryPeer.name} isSmall />
                )}
                {/* Hover overlay hint */}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-xs font-medium text-white">
                  <ArrowLeftRight className="size-3.5 text-[#f5f3ef]" /> Click to swap
                </div>
              </button>
            </>
          ) : (
            /* Side-by-Side (Split 50/50) view */
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 size-full p-2">
              <div className="rounded-xl overflow-hidden border border-white/10 bg-[#0b0f14]">
                <LocalVideoView stream={localStream} cameraOff={cameraOff && !sharing} name={name} />
              </div>
              <div className="rounded-xl overflow-hidden border border-white/10 bg-[#0b0f14]">
                <RemoteVideoView stream={primaryPeer.stream} name={primaryPeer.name} />
              </div>
            </div>
          )}

          {(shareError || shareAudioNotice || mediaError || turnWarning) && <p role="status" className="absolute bottom-24 left-1/2 z-30 w-max max-w-[90%] -translate-x-1/2 rounded-lg bg-[#0d1218] px-3 py-2 text-center text-xs text-white">{[shareError || shareAudioNotice || mediaError, turnWarning].filter(Boolean).join(' ')}</p>}
          {mediaError && (callPhase === 'ended' || callPhase === 'reconnecting' || mediaError.includes('Retry the connection') || mediaError.startsWith('Message not sent.')) && <button type="button" onClick={retryConnection} className="absolute bottom-36 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-white/30 bg-[#111] px-3 py-2 text-xs text-white">Retry connection</button>}
          {/* Floating Call Control Bar (Universal bottom overlay) */}
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex max-w-[calc(100%-1rem)] items-center gap-1 overflow-x-auto bg-[#0d1218]/90 px-2 py-2 sm:gap-3 sm:px-6 sm:py-3 backdrop-blur-md rounded-full border border-white/15 shadow-2xl [&>button]:shrink-0">
            {/* Mic Toggle */}
            <button
              onClick={toggleMic}
              aria-label={muted ? 'Unmute' : 'Mute'}
              title={muted ? 'Unmute microphone' : 'Mute microphone'}
              className={`grid size-11 place-items-center rounded-full transition-colors ${
                muted
                  ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
            </button>

            {/* Camera Toggle */}
            <button
              onClick={toggleCamera}
              aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
              className={`grid size-11 place-items-center rounded-full transition-colors ${
                cameraOff
                  ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {cameraOff ? <VideoOff className="size-5" /> : <Video className="size-5" />}
            </button>

            <button
              onClick={() => void toggleScreenShare()}
              aria-label={sharing ? 'Stop sharing screen' : 'Share screen'}
              title={sharing ? 'Stop sharing screen' : 'Share screen'}
              className={`grid size-11 place-items-center rounded-full transition-colors ${sharing ? 'bg-[#f5f3ef] text-[#0a0d12]' : 'bg-white/10 text-white hover:bg-white/20'}`}
            >
              {sharing ? <MonitorX className="size-5" /> : <MonitorUp className="size-5" />}
            </button>

            {/* Layout Toggle Button (Split 50/50 vs PiP/Spotlight) */}
            {remoteCount > 0 && (
              <button
                onClick={() => setLayout((l) => (l === 'pip' ? 'split' : 'pip'))}
                aria-label="Switch layout"
                title={layout === 'pip' ? 'Switch to Side-by-Side (50/50)' : 'Switch to Picture-in-Picture (Spotlight)'}
                className="grid size-11 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
              >
                {layout === 'pip' ? <LayoutGrid className="size-5" /> : <Maximize2 className="size-5" />}
              </button>
            )}

            {/* Swap Button (only in PiP mode) */}
            {remoteCount > 0 && layout === 'pip' && (
              <button
                onClick={() => setIsSwapped((s) => !s)}
                aria-label="Swap videos"
                title="Swap main and corner video"
                className="grid size-11 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
              >
                <ArrowLeftRight className="size-5" />
              </button>
            )}

            {/* End Call */}
            <button
              onClick={leaveRoom}
              aria-label="Leave call"
              title="Leave call"
              className="grid size-11 place-items-center rounded-full bg-red-500/90 hover:bg-red-500 text-white transition-colors"
            >
              <PhoneOff className="size-5" />
            </button>
          </div>
        </div>

        <ChatPanel open={chatOpen} onOpenChange={setChatOpen} messages={messages} draft={draft} setDraft={setDraft} onSubmit={sendMessage} />
      </section>
    </main>
  )
}
