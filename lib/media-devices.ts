export type MediaAvailability = 'both' | 'video-only' | 'audio-only' | 'unavailable' | 'unsupported'
export type MediaResult = { stream: MediaStream | null; availability: MediaAvailability }

/** Request both devices, then allow either device to work independently. */
export async function acquireMedia(
  devices: Pick<MediaDevices, 'getUserMedia'> | undefined,
  cameraId = '',
  microphoneId = '',
): Promise<MediaResult> {
  if (!devices?.getUserMedia) return { stream: null, availability: 'unsupported' }
  const video = cameraId ? { deviceId: { exact: cameraId } } : true
  const audio = microphoneId ? { deviceId: { exact: microphoneId } } : true
  try {
    return { stream: await devices.getUserMedia({ video, audio }), availability: 'both' }
  } catch {
    try {
      return { stream: await devices.getUserMedia({ video, audio: false }), availability: 'video-only' }
    } catch {
      try {
        return { stream: await devices.getUserMedia({ video: false, audio }), availability: 'audio-only' }
      } catch {
        return { stream: null, availability: 'unavailable' }
      }
    }
  }
}
