type ScoreSnapshot = { playing: boolean; volume: number; userMuted: boolean };

const listeners = new Set<() => void>();
let track: HTMLAudioElement | null = null;
let playing = false;
let userMuted = false;
let shouldBePlaying = false;
let volume = 0.28;
let volumeFrame: number | null = null;
let gestureUnlockAttached = false;
let snapshot: ScoreSnapshot = { playing, volume, userMuted };

function emit(): void {
  snapshot = { playing, volume, userMuted };
  listeners.forEach((listener) => listener());
}

function attachGestureUnlock(): void {
  if (gestureUnlockAttached || typeof window === "undefined") return;
  gestureUnlockAttached = true;
  const unlock = (): void => {
    if (shouldBePlaying && !userMuted && !playing) {
      void startBackgroundScore();
    }
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
    window.removeEventListener("touchstart", unlock);
    gestureUnlockAttached = false;
  };
  window.addEventListener("pointerdown", unlock, { once: true, passive: true });
  window.addEventListener("keydown", unlock, { once: true, passive: true });
  window.addEventListener("touchstart", unlock, { once: true, passive: true });
}

function ensureTrack(): HTMLAudioElement {
  if (track !== null) return track;
  track = new Audio("/audio/jeevan-background-score.mp3");
  track.loop = true;
  track.preload = "auto";
  track.muted = false;
  track.volume = volume;

  // Reliable continuous looping across browsers:
  // Sometimes HTML5 audio pauses on loop boundaries in certain browsers.
  track.addEventListener("ended", () => {
    if (shouldBePlaying && !userMuted) {
      track!.currentTime = 0;
      track!.play().catch(() => {});
    }
  });

  // Track state sync if browser pauses or interrupts
  track.addEventListener("pause", () => {
    if (!shouldBePlaying || userMuted) {
      playing = false;
      emit();
    }
  });

  track.addEventListener("play", () => {
    playing = true;
    emit();
  });

  return track;
}

export function getBackgroundScoreSnapshot(): ScoreSnapshot {
  return snapshot;
}

export function subscribeBackgroundScore(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function startBackgroundScore(): Promise<void> {
  if (userMuted) return;
  shouldBePlaying = true;
  const audio = ensureTrack();
  audio.volume = volume;
  try {
    await audio.play();
    playing = true;
    emit();
  } catch {
    playing = false;
    emit();
    // Autoplay policy prevented immediate playback: start on user's first gesture
    attachGestureUnlock();
  }
}

export function stopBackgroundScore(): void {
  shouldBePlaying = false;
  if (volumeFrame !== null) cancelAnimationFrame(volumeFrame);
  volumeFrame = null;
  track?.pause();
  if (track !== null) track.currentTime = 0;
  playing = false;
  emit();
}

export function pauseBackgroundScore(): void {
  track?.pause();
  playing = false;
  emit();
}

export async function toggleBackgroundScore(): Promise<void> {
  if (playing) {
    userMuted = true;
    pauseBackgroundScore();
  } else {
    userMuted = false;
    await startBackgroundScore();
  }
}

/** Raise the score gently from 28% to 58% as the manuscript journey advances. */
export function setBackgroundScorePage(page: number, total: number): void {
  const progress = total <= 1 ? 0 : Math.min(1, Math.max(0, page / (total - 1)));
  const target = 0.28 + progress * 0.3;
  const start = volume;
  const startedAt = performance.now();
  if (volumeFrame !== null) cancelAnimationFrame(volumeFrame);
  const update = (now: number): void => {
    const elapsed = Math.min(1, (now - startedAt) / 600);
    volume = start + (target - start) * elapsed;
    if (track !== null) track.volume = volume;
    if (elapsed < 1) volumeFrame = requestAnimationFrame(update);
    else {
      volumeFrame = null;
      emit();
    }
  };
  volumeFrame = requestAnimationFrame(update);
}
