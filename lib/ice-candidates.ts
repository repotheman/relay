import { diagnostic } from './diagnostics'

/** Serializes remote candidates and holds candidates for a future ICE restart. */
export class IceCandidateQueue {
  private pending: RTCIceCandidateInit[] = []
  private ufrags: Set<string> | null = null
  private work: Promise<void> = Promise.resolve()
  private closed = false

  constructor(private readonly apply: (candidate: RTCIceCandidateInit) => Promise<void>) {}

  add(candidate: RTCIceCandidateInit): Promise<void> {
    if (!candidate.candidate || this.closed) return Promise.resolve()
    // Bound memory when a peer sends candidates without a usable description.
    if (this.pending.length >= 256) return Promise.resolve()
    this.pending.push(candidate)
    return this.flush()
  }

  setRemoteDescription(sdp: string): Promise<void> {
    this.ufrags = new Set(Array.from(sdp.matchAll(/^a=ice-ufrag:(.+)\r?$/gm), (match) => match[1].trim()))
    return this.flush()
  }

  close(): void {
    this.closed = true
    this.pending = []
  }

  private flush(): Promise<void> {
    this.work = this.work.then(async () => {
      if (this.closed || !this.ufrags) return
      const deferred: RTCIceCandidateInit[] = []
      while (this.pending.length && !this.closed) {
        const candidate = this.pending.shift()!
        const ufrag = candidate.usernameFragment || candidate.candidate?.match(/(?:^|\s)ufrag\s+(\S+)/)?.[1]
        if (ufrag && this.ufrags.size && !this.ufrags.has(ufrag)) {
          deferred.push(candidate)
          continue
        }
        try { await this.apply(candidate) } catch { diagnostic('candidateFailed') }
      }
      this.pending.unshift(...deferred)
    })
    return this.work
  }
}
