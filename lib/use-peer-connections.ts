'use client'

import { useCallback, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Socket } from 'socket.io-client'
import type { CallEvent } from '@/lib/call-state'
import { IceCandidateQueue } from '@/lib/ice-candidates'
import { diagnostic, mediaConnectionDiagnostic } from '@/lib/diagnostics'

export type RemotePeer = { stream: MediaStream | null; name: string }

type Options = {
  socketRef: RefObject<Socket | null>
  iceServersRef: RefObject<RTCIceServer[]>
  streamRef: RefObject<MediaStream | null>
  screenRef: RefObject<MediaStream | null>
  audioMixRef: RefObject<{ context: AudioContext; track: MediaStreamTrack } | null>
  dispatchCall: Dispatch<CallEvent>
  setMediaError: Dispatch<SetStateAction<string>>
}

export function usePeerConnections({ socketRef, iceServersRef, streamRef, screenRef, audioMixRef, dispatchCall, setMediaError }: Options) {
  const [remotePeers, setRemotePeers] = useState<Map<string, RemotePeer>>(new Map())
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map())
  const candidateQueueRef = useRef<Map<string, IceCandidateQueue>>(new Map())
  const peerStreamsRef = useRef<Map<string, MediaStream>>(new Map())
  const peerCleanupRef = useRef<Map<string, () => void>>(new Map())

  // ── Peer helpers ────────────────────────────────────────────────────────────

  function removePeer(peerId: string) {
    peerCleanupRef.current.get(peerId)?.()
    peerCleanupRef.current.delete(peerId)
    peersRef.current.get(peerId)?.close()
    peersRef.current.delete(peerId)
    candidateQueueRef.current.get(peerId)?.close()
    candidateQueueRef.current.delete(peerId)
    peerStreamsRef.current.delete(peerId)
    setRemotePeers((prev) => {
      const next = new Map(prev)
      next.delete(peerId)
      return next
    })
  }

  function candidateQueue(peerId: string) {
    let queue = candidateQueueRef.current.get(peerId)
    if (!queue) {
      queue = new IceCandidateQueue(async (candidate) => {
        const pc = peersRef.current.get(peerId)
        if (pc) await pc.addIceCandidate(candidate)
      })
      candidateQueueRef.current.set(peerId, queue)
    }
    return queue
  }

  function createPeerConnection(peerId: string, peerName: string, initiator = false): RTCPeerConnection {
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
      if (candidate?.candidate && socketRef.current) {
        socketRef.current.emit('webrtc-ice', { targetId: peerId, candidate: candidate.toJSON() })
      }
    }

    // When remote media arrives — use a STABLE MediaStream per peer so
    // the React state reference doesn't change on every track, which would
    // trigger useEffect → play() → AbortError loops.
    pc.ontrack = (event) => {
      diagnostic('remoteTrack')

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

    let attemptedRestart = false
    let restartTimer: ReturnType<typeof setTimeout> | undefined
    let disconnectedTimer: ReturnType<typeof setTimeout> | undefined
    peerCleanupRef.current.set(peerId, () => {
      clearTimeout(restartTimer)
      clearTimeout(disconnectedTimer)
      pc.onconnectionstatechange = null
      pc.onicecandidate = null
      pc.ontrack = null
    })
    function attemptRestart() {
      if (peersRef.current.get(peerId) !== pc || pc.connectionState === 'connected') return
      if (!initiator || !socketRef.current?.connected) {
        setMediaError('Video connection failed. Check your network and retry; some networks require a working TURN relay.')
        return
      }
      if (attemptedRestart) return
      attemptedRestart = true
      setMediaError('Connection interrupted. Trying to restore the call…')
      restartTimer = setTimeout(() => {
        if (peersRef.current.get(peerId) === pc && pc.connectionState !== 'connected') {
          setMediaError('Could not restore the call. Retry the connection.')
        }
      }, 15000)
      void (async () => {
        try {
          const offer = await pc.createOffer({ iceRestart: true })
          await pc.setLocalDescription(offer)
          if (peersRef.current.get(peerId) === pc) socketRef.current?.emit('webrtc-offer', { targetId: peerId, offer })
        } catch {
          clearTimeout(restartTimer)
          if (peersRef.current.get(peerId) === pc) setMediaError('Could not restore the call. Retry the connection.')
        }
      })()
    }
    pc.onconnectionstatechange = () => {
      if (peersRef.current.get(peerId) !== pc) {
        clearTimeout(restartTimer)
        clearTimeout(disconnectedTimer)
        return
      }
      mediaConnectionDiagnostic(pc.connectionState)
      if (pc.connectionState === 'connected') {
        clearTimeout(restartTimer)
        clearTimeout(disconnectedTimer)
        attemptedRestart = false
        dispatchCall({ type: 'media-changed', status: 'connected' })
        setMediaError((current) => current.startsWith('Connection interrupted.') || current.startsWith('Video connection failed.') || current.startsWith('Could not restore the call.') ? '' : current)
      }
      if (pc.connectionState === 'disconnected') {
        dispatchCall({ type: 'media-changed', status: 'reconnecting' })
        setMediaError('Connection interrupted. Trying to restore the call…')
        clearTimeout(disconnectedTimer)
        disconnectedTimer = setTimeout(attemptRestart, 5000)
      }
      if (pc.connectionState === 'failed') {
        dispatchCall({ type: 'media-changed', status: 'reconnecting' })
        clearTimeout(disconnectedTimer)
        attemptRestart()
      }
      if (pc.connectionState === 'closed') {
        clearTimeout(restartTimer)
        clearTimeout(disconnectedTimer)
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

  const clearPeerConnections = useCallback((updateState = true) => {
    peerCleanupRef.current.forEach((cleanup) => cleanup())
    peerCleanupRef.current.clear()
    peersRef.current.forEach((pc) => pc.close())
    peersRef.current.clear()
    candidateQueueRef.current.forEach((queue) => queue.close())
    candidateQueueRef.current.clear()
    peerStreamsRef.current.clear()
    if (updateState) setRemotePeers(new Map())
  }, [])

  return { remotePeers, peersRef, removePeer, candidateQueue, createPeerConnection, clearPeerConnections }
}
