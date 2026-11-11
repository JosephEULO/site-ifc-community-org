/**
 * Reads duration and grabs an early frame from a local video to use as its thumbnail.
 * Runs entirely in the browser; resolves with nulls if the browser can't decode the file.
 */
export function inspectVideo(url: string, timeoutMs = 5000): Promise<{ durationSec: number; poster: string | null }> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: { durationSec: number; poster: string | null }) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      const timer = setTimeout(() => finish({ durationSec: Number.isFinite(video.duration) ? Math.round(video.duration) : 0, poster: null }), timeoutMs);
      video.addEventListener('loadeddata', () => {
        video.currentTime = Math.min(0.5, (video.duration || 1) / 4);
      });
      video.addEventListener('seeked', () => {
        try {
          const canvas = document.createElement('canvas');
          const w = Math.min(960, video.videoWidth || 960);
          canvas.width = w;
          canvas.height = Math.round((w * (video.videoHeight || 540)) / (video.videoWidth || 960));
          canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);
          clearTimeout(timer);
          finish({ durationSec: Math.round(video.duration || 0), poster: canvas.toDataURL('image/jpeg', 0.82) });
        } catch {
          clearTimeout(timer);
          finish({ durationSec: Math.round(video.duration || 0), poster: null });
        }
      });
      video.addEventListener('error', () => {
        clearTimeout(timer);
        finish({ durationSec: 0, poster: null });
      });
    } catch {
      finish({ durationSec: 0, poster: null });
    }
  });
}
