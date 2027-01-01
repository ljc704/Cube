// Synthesized minimalist timer sound effects via Web Audio API (no external audio assets)

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockTimerSound(): void {
  getAudioContext();
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playTimerStartSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 520, 0, 0.045, 0.07, 'triangle');
}

export function playTimerStopSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 680, 0, 0.055, 0.08, 'sine');
}

export function playSinglePbSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 880, 0, 0.13, 0.1, 'sine');
  playTone(ctx, 1174.66, 0.085, 0.22, 0.11, 'sine');
}

export function playAo5PbSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, 783.99, 0, 0.11, 0.09, 'sine');
  playTone(ctx, 1046.5, 0.075, 0.13, 0.1, 'sine');
  playTone(ctx, 1318.51, 0.155, 0.26, 0.12, 'sine');
}
