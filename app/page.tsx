'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import {
  ArrowLeftRight, Check, Copy, LayoutGrid, LockKeyhole, Maximize2,
  MessageCircle, Mic, MicOff, MonitorUp, MonitorX, PhoneOff, RefreshCw, Send,
  ShieldCheck, Users, Video, VideoOff, Wifi,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

type ChatMessage = { id: string; author: string; text: string; mine: boolean; time: string }
type RemotePeer  = { stream: MediaStream | null; name: string }

// ─── Cryptographically Secure Room ID Generator ──────────────────────────────
// Generates unguessable 16-character IDs like '7k3w-8mpq-94zb-x12f' (~78 bits entropy)
function generateSecureRoomId(): string {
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

async function encryptMessage(room: string, text: string) {
  const iv  = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(room)
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(text),
  )
  return `${btoa(String.fromCharCode(...iv))}.${btoa(String.fromCharCode(...new Uint8Array(data)))} `
}

async function decryptMessage(room: string, payload: string) {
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

// ─── Video Tile Components ───────────────────────────────────────────────────

function LocalVideoView({
  stream,
  cameraOff,
  name,
  isSmall = false,
}: {
  stream: MediaStream | null
  cameraOff: boolean
  name: string
  isSmall?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = ref.current
    if (!video || !stream) return
    if (video.srcObject === stream) return
    video.srcObject = stream
    video.play().catch(() => {})
  }, [stream])

  return (
    <div className="relative size-full overflow-hidden bg-[#131920] flex items-center justify-center">
      <video
        ref={ref}
        autoPlay
        muted
        playsInline
        className={`size-full object-cover ${cameraOff ? 'hidden' : ''}`}
      />
      <div className={`${cameraOff ? 'flex' : 'hidden'} absolute inset-0 items-center justify-center`}>
        <div className={`grid ${isSmall ? 'size-12 text-sm' : 'size-24 text-3xl'} place-items-center rounded-full bg-[#25303b] text-white`}>
          {name.slice(0, 2).toUpperCase()}
        </div>
      </div>

      
      <div className="absolute left-3 top-3 rounded-md bg-black/60 backdrop-blur-md px-2.5 py-1 text-xs text-white">
        You · {name}
      </div>
    </div>
  )
}

function RemoteVideoView({
  stream,
  name,
  isSmall = false,
}: {
  stream: MediaStream | null
  name: string
  isSmall?: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const [playBlocked, setPlayBlocked] = useState(false)

  useEffect(() => {
    const video = ref.current
    if (!video || !stream) return

    // Only re-attach if the stream actually changed
    if (video.srcObject === stream) return
    video.srcObject = stream

    // Small delay lets the browser settle the srcObject before we call play().
    // Without this, rapid React renders can cause "play() interrupted by new load".
    const timer = setTimeout(() => {
      if (video.paused) {
        video.play()
          .then(() => setPlayBlocked(false))
          .catch((err) => {
            if (err.name === 'NotAllowedError') {
              console.warn('[WebRTC] Autoplay blocked, tap required')
              setPlayBlocked(true)
            }
            // AbortError is harmless — just means React re-rendered; ignore it
          })
      }
    }, 100)

    return () => clearTimeout(timer)
  }, [stream])

  const handleManualPlay = (e: React.MouseEvent) => {
    e.stopPropagation()
    const video = ref.current
    if (video) {
      video
        .play()
        .then(() => setPlayBlocked(false))
        .catch(() => {
          // Fallback: Start muted if audio policy is stubborn, then unmute
          video.muted = true
          video.play().then(() => {
            video.muted = false
            setPlayBlocked(false)
          }).catch(console.error)
        })
    }
  }

  if (!stream) {
    return (
      <div className="relative size-full overflow-hidden bg-[#131920] flex flex-col items-center justify-center p-4">
        <div className={`grid ${isSmall ? 'size-12 text-sm' : 'size-20 sm:size-24 text-2xl sm:text-3xl'} place-items-center rounded-full bg-[#25303b] text-white animate-pulse`}>
          {name.slice(0, 2).toUpperCase()}
        </div>
        <p className="mt-3 text-xs sm:text-sm text-[#8d96a3]">
          Connecting with {name}…
        </p>
      </div>
    )
  }

  return (
    <div className="relative size-full overflow-hidden bg-[#131920]">
      <video
        ref={ref}
        autoPlay
        playsInline
        className="size-full object-cover"
      />
      {playBlocked && (
        <button
          type="button"
          onClick={handleManualPlay}
          className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/85 p-4 text-center cursor-pointer transition-opacity backdrop-blur-sm border-none focus:outline-none"
        >
          <div className="grid size-14 place-items-center rounded-full bg-[#c7f36b] text-[#0a0d12] shadow-2xl mb-3 animate-pulse">
            <Video className="size-7" />
          </div>
          <span className="font-semibold text-white text-base">Tap to play {name}&apos;s stream</span>
          <span className="text-xs text-[#c7f36b] mt-1.5 font-medium">Click / Tap anywhere on this box</span>
        </button>
      )}
      <div className="absolute left-3 top-3 rounded-md bg-black/60 backdrop-blur-md px-2.5 py-1 text-xs text-white">
        {name}
      </div>
    </div>
  )
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function Page() {
  const [mounted,        setMounted]        = useState(false)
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
  const [shareAudioNotice, setShareAudioNotice] = useState('')
  const [chatOpen,       setChatOpen]       = useState(true)
  const [draft,          setDraft]          = useState('')
  const [messages,       setMessages]       = useState<ChatMessage[]>([])
  const [status,         setStatus]         = useState<'offline' | 'connecting' | 'connected'>('offline')
  const [remotePeers,    setRemotePeers]    = useState<Map<string, RemotePeer>>(new Map())
  const [localStream,    setLocalStream]    = useState<MediaStream | null>(null)
  const [layout,         setLayout]         = useState<'pip' | 'split'>('pip')
  const [isSwapped,      setIsSwapped]      = useState(false)

  const socketRef       = useRef<Socket | null>(null)
  const iceServersRef   = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }])
  const localVideoRef   = useRef<HTMLVideoElement>(null)
  const streamRef       = useRef<MediaStream | null>(null)
  const screenRef       = useRef<MediaStream | null>(null)
  const audioMixRef     = useRef<{ context: AudioContext; track: MediaStreamTrack } | null>(null)
  const peersRef          = useRef<Map<string, RTCPeerConnection>>(new Map())
  const candidateQueueRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())
  const peerStreamsRef     = useRef<Map<string, MediaStream>>(new Map())
  const messagesEndRef    = useRef<HTMLDivElement>(null)
  // Promise that resolves once getUserMedia has finished (success or failure)
  const streamReadyRef  = useRef<Promise<MediaStream | null>>(Promise.resolve(null))

  // Detect room from query parameter (e.g. ?room=xyz) or generate a strong ID
  useEffect(() => {
    setMounted(true)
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

  // Auto-scroll chat to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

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
    socketRef.current?.disconnect()
    screenRef.current?.getTracks().forEach((t) => t.stop())
    audioMixRef.current?.track.stop()
    void audioMixRef.current?.context.close()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    peersRef.current.forEach((pc) => pc.close())
  }, [])

  // ── Peer helpers ────────────────────────────────────────────────────────────

  function removePeer(peerId: string) {
    peersRef.current.get(peerId)?.close()
    peersRef.current.delete(peerId)
    candidateQueueRef.current.delete(peerId)
    peerStreamsRef.current.delete(peerId)
    setRemotePeers((prev) => {
      const next = new Map(prev)
      next.delete(peerId)
      return next
    })
  }

  async function drainCandidateQueue(peerId: string, pc: RTCPeerConnection) {
    const queue = candidateQueueRef.current.get(peerId) || []
    if (queue.length > 0) {
      for (const cand of queue) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand))
        } catch (err) {
          console.warn('[WebRTC] Error applying buffered ICE candidate:', err)
        }
      }
      candidateQueueRef.current.delete(peerId)
    }
  }

  function createPeerConnection(peerId: string, peerName: string): RTCPeerConnection {
    const existing = peersRef.current.get(peerId)
    if (existing) {
      return existing
    }

    const pc = new RTCPeerConnection({ iceServers: iceServersRef.current })

    // Push local tracks into the peer connection
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        const outgoing = track.kind === 'video'
          ? screenRef.current?.getVideoTracks()[0] || track
          : audioMixRef.current?.track || track
        pc.addTrack(outgoing, streamRef.current!)
      })
    }

    // Forward ICE candidates to target peer via signaling
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && socketRef.current) {
        socketRef.current.emit('webrtc-ice', { targetId: peerId, candidate })
      }
    }

    // When remote media arrives — use a STABLE MediaStream per peer so
    // the React state reference doesn't change on every track, which would
    // trigger useEffect → play() → AbortError loops.
    pc.ontrack = (event) => {
      console.log(`[WebRTC] Got ${event.track.kind} track from ${peerId}`)

      // Get or create one stable MediaStream for this peer
      let peerStream = peerStreamsRef.current.get(peerId)
      if (!peerStream) {
        peerStream = event.streams?.[0] || new MediaStream()
        peerStreamsRef.current.set(peerId, peerStream)
      }

      // Add the track if it's not already in the stream
      if (!peerStream.getTracks().some((t) => t.id === event.track.id)) {
        peerStream.addTrack(event.track)
      }

      // Update React state — the stream REFERENCE stays the same after the
      // first call, so RemoteVideoView's useEffect won't re-fire and spam play().
      setRemotePeers((prev) => {
        const existing = prev.get(peerId)
        if (existing?.stream === peerStream) {
          // Same reference already stored — no state update needed
          return prev
        }
        return new Map(prev).set(peerId, { stream: peerStream, name: peerName })
      })
    }

    pc.onconnectionstatechange = () => {
      console.log(`[WebRTC] Connection with ${peerId} is now ${pc.connectionState}`)
      if (pc.connectionState === 'failed') {
        setMediaError('Video connection failed. Check your network and rejoin the room; some networks require a working TURN relay.')
        pc.restartIce?.()
      }
    }

    peersRef.current.set(peerId, pc)
    // Register placeholder tile so UI displays connection progress
    setRemotePeers((prev) => {
      if (prev.has(peerId)) return prev
      return new Map(prev).set(peerId, { stream: null, name: peerName })
    })

    return pc
  }

  // ── Join / leave ────────────────────────────────────────────────────────────

  function joinRoom(event: React.FormEvent) {
    event.preventDefault()
    const cleanRoom = room.trim() || generateSecureRoomId()
    const cleanName = name.trim() || 'Guest'
    setRoom(cleanRoom)
    setJoined(true)
    setStatus('connecting')

    const socket = io({ transports: ['websocket', 'polling'] })
    socketRef.current = socket

    // Kick off camera/mic access
    let streamResolve!: (s: MediaStream | null) => void
    streamReadyRef.current = new Promise((res) => { streamResolve = res })
    setMediaError('')
    const mediaDevices = navigator.mediaDevices
    if (!mediaDevices?.getUserMedia) {
      setMediaError('Camera access is unavailable. Open this site over HTTPS (or localhost) in a supported browser.')
      streamResolve(null)
    } else {
      void (async () => {
        let stream: MediaStream | null = null
        try {
          stream = await mediaDevices.getUserMedia({ video: true, audio: true })
        } catch (err) {
          console.warn('Camera and microphone access failed:', err)
          // A missing or blocked microphone should not prevent camera video.
          try {
            stream = await mediaDevices.getUserMedia({ video: true, audio: false })
            setMediaError('Microphone unavailable. Camera video is still enabled.')
          } catch (cameraErr) {
            console.warn('Camera access failed:', cameraErr)
            setMediaError('Camera unavailable. Check browser permissions and that another app is not using it, then rejoin.')
          }
        }
        if (socketRef.current !== socket) {
          stream?.getTracks().forEach((track) => track.stop())
          streamResolve(null)
          return
        }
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
    socket.on('connect_error', () => setStatus('offline'))
    socket.on('room-error', (message: string) => {
      setMediaError(message)
      setStatus('offline')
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
      if (Array.isArray(iceServers)) {
        iceServersRef.current = iceServers
        if (!iceServers.some((server) => (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) => /^turns?:/.test(url)))) {
          setMediaError('ExpressTURN is not configured on the server. Calls across different networks may fail.')
        }
      }
      console.log('[WebRTC] Existing peers in room:', peers)
      await streamReadyRef.current
      for (const { peerId, name: peerName } of peers) {
        createPeerConnection(peerId, peerName)
      }
    })

    // ── A new peer entered the room after us → we send offer ──
    socket.on('peer-joined', async ({ peerId, name: peerName }: { peerId: string; name: string }) => {
      console.log('[WebRTC] New peer joined:', peerId, peerName)
      await streamReadyRef.current
      const pc = createPeerConnection(peerId, peerName)
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        })
        await pc.setLocalDescription(offer)
        socket.emit('webrtc-offer', { targetId: peerId, offer, name: cleanName })
      } catch (err) {
        console.error('[WebRTC] Failed to create offer:', err)
      }
    })

    // ── We received an offer → set remote, drain ICE, send answer ──
    socket.on('webrtc-offer', async ({
      peerId, offer, name: peerName,
    }: { peerId: string; offer: RTCSessionDescriptionInit; name: string }) => {
      console.log('[WebRTC] Handling offer from:', peerId)
      await streamReadyRef.current
      const pc = createPeerConnection(peerId, peerName ?? 'Peer')
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(offer))
        await drainCandidateQueue(peerId, pc)
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        socket.emit('webrtc-answer', { targetId: peerId, answer })
      } catch (err) {
        console.error('[WebRTC] Failed to handle offer:', err)
      }
    })

    // ── We received an answer → set remote, drain ICE ──
    socket.on('webrtc-answer', async ({ peerId, answer }: { peerId: string; answer: RTCSessionDescriptionInit }) => {
      console.log('[WebRTC] Handling answer from:', peerId)
      const pc = peersRef.current.get(peerId)
      if (pc) {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(answer))
          await drainCandidateQueue(peerId, pc)
        } catch (err) {
          console.error('[WebRTC] Failed to set remote answer:', err)
        }
      }
    })

    // ── Trickle ICE candidates (with queueing if remoteDescription not ready) ──
    socket.on('webrtc-ice', async ({ peerId, candidate }: { peerId: string; candidate: RTCIceCandidateInit }) => {
      const pc = peersRef.current.get(peerId)
      if (pc && pc.remoteDescription && pc.remoteDescription.type) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate))
        } catch (err) {
          console.warn('[WebRTC] Error adding ICE candidate:', err)
        }
      } else {
        const queue = candidateQueueRef.current.get(peerId) || []
        queue.push(candidate)
        candidateQueueRef.current.set(peerId, queue)
      }
    })

    // ── Peer left ──
    socket.on('peer-left', ({ peerId }: { peerId: string }) => {
      candidateQueueRef.current.delete(peerId)
      removePeer(peerId)
    })
  }

  function leaveRoom() {
    socketRef.current?.disconnect()
    socketRef.current = null
    screenRef.current?.getTracks().forEach((t) => t.stop())
    screenRef.current = null
    audioMixRef.current?.track.stop()
    void audioMixRef.current?.context.close()
    audioMixRef.current = null
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    peersRef.current.forEach((pc) => pc.close())
    peersRef.current.clear()
    candidateQueueRef.current.clear()
    peerStreamsRef.current.clear()
    setRemotePeers(new Map())
    setLocalStream(null)
    setSharing(false)
    setShareError('')
    setMediaError('')
    setShareAudioNotice('')
    setMuted(false)
    setCameraOff(false)
    setIsSwapped(false)
    setJoined(false)
    setStatus('offline')
    setMessages([])
  }

  // ── Chat send ────────────────────────────────────────────────────────────────

  async function sendMessage(event: React.FormEvent) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || !socketRef.current) return
    const ciphertext = await encryptMessage(room, text)
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    socketRef.current.emit('chat-message', { ciphertext, author: name || 'Guest' })
    setMessages((curr) => [...curr, { id: crypto.randomUUID(), author: 'You', text, mine: true, time }])
    setDraft('')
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
      await navigator.clipboard?.writeText(inviteUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    } catch (err) {
      console.error('Failed to copy to clipboard', err)
    }
  }

  const remoteCount = remotePeers.size
  const primaryPeer = remoteCount > 0 ? Array.from(remotePeers.values())[0] : null

  // ─── Landing page ─────────────────────────────────────────────────────────────

  if (!joined) return (
    <main className="min-h-screen bg-[#0a0d12] px-6 py-7 text-white">
      <div className="mx-auto flex min-h-[calc(100vh-56px)] max-w-6xl flex-col">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="grid size-9 place-items-center rounded-xl bg-[#c7f36b] text-[#0a0d12]">
              <Video className="size-5" />
            </div>
            <b className="text-lg">relay<span className="text-[#c7f36b]">.</span></b>
          </div>
          <span className="hidden items-center gap-2 text-xs text-[#8d96a3] sm:flex">
            <ShieldCheck className="size-4 text-[#c7f36b]" /> No account required.
          </span>
        </header>

        <section className="grid flex-1 items-center gap-16 py-14 lg:grid-cols-[1fr_420px]">
          <div>
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[.03] px-3 py-1.5 text-xs text-[#aab3bf]">
              <span className="size-1.5 rounded-full bg-[#c7f36b]" /> Private rooms, built for humans
            </div>
            <h1 className="text-5xl font-semibold leading-none tracking-[-.05em] sm:text-7xl">
              Talk face to face.<br />
              <span className="text-[#c7f36b]">Nothing else.</span>
            </h1>
            <p className="mt-7 max-w-md leading-7 text-[#8d96a3]">
              Peer-to-peer video and encrypted chat. Share a link, join the room, and get to work.
            </p>
            <div className="mt-10 flex gap-6 text-sm text-[#aab3bf]">
              <span className="flex items-center gap-2"><Wifi className="size-4 text-[#c7f36b]" /> Peer-to-peer</span>
              <span className="flex items-center gap-2"><LockKeyhole className="size-4 text-[#c7f36b]" /> Encrypted</span>
            </div>
          </div>

          <form onSubmit={joinRoom} className="rounded-3xl border border-white/10 bg-[#11161d] p-8 shadow-2xl">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-[.18em] text-[#c7f36b]">Start a call</p>
              {isFromInvite && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#c7f36b]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#c7f36b]">
                  <Check className="size-3" /> Invite link loaded
                </span>
              )}
            </div>
            <h2 className="mt-3 text-2xl font-semibold">Your room is ready.</h2>

            <label className="mt-6 block text-sm text-[#b8c0ca]" htmlFor="name">Your name</label>
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-[#0b0f14] px-4 text-sm outline-none focus:border-[#c7f36b]"
              placeholder="e.g. Alex"
            />

            <div className="mt-5 flex items-center justify-between">
              <label className="block text-sm text-[#b8c0ca]" htmlFor="room">
                Room ID <span className="text-xs text-[#68727e]">(acts as encryption key)</span>
              </label>
              <button
                type="button"
                onClick={refreshRoomId}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#c7f36b] hover:underline"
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
              className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-[#0b0f14] px-4 font-mono text-sm tracking-wide text-[#c7f36b] outline-none focus:border-[#c7f36b]"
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
                  className="inline-flex items-center gap-1 font-medium text-[#c7f36b] hover:underline disabled:opacity-50"
                >
                  {copied ? (
                    <>
                      <Check className="size-3 text-[#c7f36b]" /> Copied!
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

            <button className="mt-6 h-12 w-full rounded-xl bg-[#c7f36b] font-semibold text-[#0a0d12] transition-colors hover:bg-[#d7ff83]">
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
    <main className="min-h-screen bg-[#090c10] text-white">
      <header className="flex h-16 items-center justify-between border-b border-white/10 px-5 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="grid size-8 place-items-center rounded-lg bg-[#c7f36b] text-[#0a0d12]">
            <Video className="size-4" />
          </div>
          <b>relay<span className="text-[#c7f36b]">.</span></b>
          <span suppressHydrationWarning className="rounded-md bg-white/[.05] px-2.5 py-1 font-mono text-xs text-[#9ca6b3]">{room}</span>
        </div>

        <div className="flex items-center gap-3">
          {remoteCount > 0 && (
            <span className="hidden items-center gap-1.5 text-xs text-[#8d96a3] sm:flex">
              <Users className="size-4 text-[#c7f36b]" />{remoteCount + 1} in call
            </span>
          )}
          <span className="hidden items-center gap-2 text-xs text-[#8d96a3] sm:flex">
            <span className={`size-1.5 rounded-full ${status === 'connected' ? 'bg-[#c7f36b]' : 'bg-amber-400'}`} />
            {status === 'connected' ? 'Connected' : 'Local preview'}
          </span>
          <button
            onClick={copyInvite}
            className={`rounded-lg border px-3 py-2 text-xs transition-colors ${
              copied
                ? 'border-[#c7f36b] bg-[#c7f36b]/10 text-[#c7f36b]'
                : 'border-white/10 text-[#b8c0ca] hover:bg-white/[.05]'
            }`}
          >
            {copied ? (
              <>
                <Check className="mr-1.5 inline size-3.5 text-[#c7f36b]" />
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

      <section className="mx-auto grid h-[calc(100vh-64px)] max-w-[1440px] gap-3 p-3 sm:p-4 lg:grid-cols-[1fr_360px] overflow-hidden">

        {/* ── Video stage ── */}
        <div className="relative h-full w-full overflow-hidden rounded-2xl border border-white/10 bg-[#131920]">
          {remoteCount === 0 || !primaryPeer ? (
            /* Solo view (waiting for partner) */
            <>
              <LocalVideoView stream={localStream} cameraOff={cameraOff && !sharing} name={name} />
              <div className="absolute top-4 right-4 z-10 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/60 backdrop-blur-md px-3.5 py-1.5 text-xs text-[#aab3bf]">
                <span className="size-2 rounded-full bg-amber-400 animate-pulse" />
                Waiting for partner to join...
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
                className="group absolute top-4 right-4 z-20 w-36 h-48 sm:w-56 sm:h-38 md:w-64 md:h-44 rounded-2xl overflow-hidden border-2 border-white/20 shadow-2xl bg-[#0b0f14] transition-all duration-200 hover:scale-[1.03] hover:border-[#c7f36b]/80 text-left focus:outline-none"
              >
                {!isSwapped ? (
                  <LocalVideoView stream={localStream} cameraOff={cameraOff && !sharing} name={name} isSmall />
                ) : (
                  <RemoteVideoView stream={primaryPeer.stream} name={primaryPeer.name} isSmall />
                )}
                {/* Hover overlay hint */}
                <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-xs font-medium text-white">
                  <ArrowLeftRight className="size-3.5 text-[#c7f36b]" /> Click to swap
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

          {(shareError || shareAudioNotice || mediaError) && <p role="status" className="absolute bottom-24 left-1/2 z-30 w-max max-w-[90%] -translate-x-1/2 rounded-lg bg-[#0d1218] px-3 py-2 text-center text-xs text-white">{shareError || shareAudioNotice || mediaError}</p>}
          {/* Floating Call Control Bar (Universal bottom overlay) */}
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 sm:gap-3 bg-[#0d1218]/90 backdrop-blur-md px-4 sm:px-6 py-2.5 sm:py-3 rounded-full border border-white/15 shadow-2xl">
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
              className={`grid size-11 place-items-center rounded-full transition-colors ${sharing ? 'bg-[#c7f36b] text-[#0a0d12]' : 'bg-white/10 text-white hover:bg-white/20'}`}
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

        {/* ── Chat panel ── */}
        <aside className={`flex h-full flex-col rounded-2xl border border-white/10 bg-[#11161d] overflow-hidden ${chatOpen ? '' : 'hidden lg:flex'}`}>
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5 bg-[#0e1319]">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-sm">Room Chat</h2>
                <span className="rounded-full bg-[#c7f36b]/15 px-2 py-0.5 text-[10px] font-medium text-[#c7f36b]">Encrypted</span>
              </div>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#82909f]">
                <LockKeyhole className="size-3 text-[#c7f36b]" /> AES-GCM Encrypted
              </p>
            </div>
            <button
              onClick={() => setChatOpen(false)}
              className="rounded-lg p-1.5 text-[#8d96a3] hover:bg-white/5 hover:text-white transition-colors"
              aria-label="Close chat"
            >
              ×
            </button>
          </div>

          {/* Scrollable messages container */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5 custom-scrollbar">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-sm text-[#68727e] p-4">
                <div className="grid size-12 place-items-center rounded-2xl bg-white/[0.03] border border-white/5 mb-3">
                  <MessageCircle className="size-6 text-[#c7f36b]" />
                </div>
                <p className="font-medium text-[#c7f36b]">Encrypted Room Chat</p>
                <p className="mt-1 text-xs max-w-[210px] text-[#8d96a3]">
                  Messages are encrypted with the room ID. Anyone with the room ID can read them.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.mine ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-baseline gap-1.5 px-1 mb-1 text-[11px] text-[#82909f]">
                    <span className="font-medium">{msg.author}</span>
                    <span className="text-[10px] opacity-75">{msg.time}</span>
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap leading-relaxed shadow-sm ${
                      msg.mine
                        ? 'bg-[#c7f36b] text-[#0a0d12] rounded-br-xs font-normal font-sans'
                        : 'bg-white/[.08] text-white rounded-bl-xs border border-white/5'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Chat input form */}
          <form onSubmit={sendMessage} className="flex items-center gap-2 border-t border-white/10 p-3 bg-[#0e1319]">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type an encrypted message..."
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0b0f14] px-3.5 py-2.5 text-sm text-white placeholder-[#586370] outline-none transition-colors focus:border-[#c7f36b]"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Send message"
              className="grid size-10 place-items-center rounded-xl bg-[#c7f36b] text-[#0a0d12] disabled:opacity-40 disabled:cursor-not-allowed transition-all hover:bg-[#d7ff83] active:scale-95"
            >
              <Send className="size-4" />
            </button>
          </form>
        </aside>

        {/* Mobile chat toggle */}
        <button
          onClick={() => setChatOpen(true)}
          className="fixed bottom-5 right-5 grid size-12 place-items-center rounded-full bg-[#c7f36b] text-[#0a0d12] lg:hidden"
          aria-label="Open chat"
        >
          <MessageCircle />
        </button>
      </section>
    </main>
  )
}
