/**
 * WCA 15-second inspection voice & chime alerts (8s, 12s, +2, DNF).
 * Combines Web Speech API ("8 seconds" / "12 seconds") with a subtle Web Audio API
 * chime fallback so alerts work reliably across desktop, iOS, and Android tablets.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Call inside a user gesture (tap / keydown) when starting inspection so mobile
 * browsers allow subsequent Web Audio / SpeechSynthesis playback.
 */
export function unlockInspectionAudio() {
  getAudioContext();
}

function playBeep(freq: number, durationSec: number, delaySec = 0, volume = 0.14) {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  } catch {
    // Ignore audio errors
  }
}

function speak(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = 1.08;
    utter.volume = 1;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors
  }
}

export type InspectionMilestone = '8s' | '12s' | '+2' | 'dnf';

export function announceInspection(milestone: InspectionMilestone) {
  if (milestone === '8s') {
    playBeep(880, 0.12, 0, 0.12);
    speak('8 seconds');
  } else if (milestone === '12s') {
    playBeep(1046, 0.11, 0, 0.14);
    playBeep(1046, 0.11, 0.15, 0.14);
    speak('12 seconds');
  } else if (milestone === '+2') {
    playBeep(520, 0.22, 0, 0.16);
    speak('plus 2');
  } else if (milestone === 'dnf') {
    playBeep(330, 0.3, 0, 0.18);
    speak('D N F');
  }
}

export function announceJudgeReady() {
  playBeep(740, 0.08, 0, 0.09);
  speak('Ready?');
}
