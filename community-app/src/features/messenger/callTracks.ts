/** Sends sound and picture only as this member has them switched on. */
export function share(stream: MediaStream | null, on: { mic: boolean; camera: boolean }) {
  stream?.getAudioTracks().forEach((x) => { x.enabled = on.mic; });
  stream?.getVideoTracks().forEach((x) => { x.enabled = on.camera; });
}
