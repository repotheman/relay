'use client'

import { useEffect, useRef, useState } from 'react'
import { Video } from 'lucide-react'

// ─── Video Tile Components ───────────────────────────────────────────────────

export function LocalVideoView({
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
        className={`size-full object-cover ${cameraOff || !stream?.getVideoTracks().length ? 'hidden' : ''}`}
      />
      <div className={`${cameraOff || !stream?.getVideoTracks().length ? 'flex' : 'hidden'} absolute inset-0 items-center justify-center`}>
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

export function RemoteVideoView({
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
          }).catch(() => console.warn('[WebRTC] Playback failed'))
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
          <div className="grid size-14 place-items-center rounded-full bg-[#f5f3ef] text-[#0a0d12] shadow-2xl mb-3 animate-pulse">
            <Video className="size-7" />
          </div>
          <span className="font-semibold text-white text-base">Tap to play {name}&apos;s stream</span>
          <span className="text-xs text-[#f5f3ef] mt-1.5 font-medium">Click / Tap anywhere on this box</span>
        </button>
      )}
      <div className="absolute left-3 top-3 rounded-md bg-black/60 backdrop-blur-md px-2.5 py-1 text-xs text-white">
        {name}
      </div>
    </div>
  )
}

