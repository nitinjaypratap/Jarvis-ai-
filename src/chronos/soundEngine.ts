import type { AlarmToneId } from './types';

class SciFiSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private alarmLoopTimer: number | null = null;

  public setMuted(next: boolean): void {
    this.muted = next;
    if (next) this.stopAlarmLoop();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'sine',
    gainLevel = 0.08,
    delaySec = 0,
    endFreq?: number,
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    try {
      const t0 = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t0 + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(gainLevel, t0 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + durationSec + 0.02);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  public playClick(): void {
    this.tone(860, 0.045, 'triangle', 0.055, 0, 520);
  }

  public playToggle(on = true): void {
    if (on) {
      this.tone(520, 0.055, 'sine', 0.06, 0, 780);
      this.tone(920, 0.065, 'triangle', 0.04, 0.04);
    } else {
      this.tone(740, 0.055, 'sine', 0.055, 0, 420);
    }
  }

  public playLap(): void {
    this.tone(988, 0.07, 'sine', 0.075, 0);
    this.tone(1318, 0.09, 'triangle', 0.055, 0.06);
  }

  public playEquals(): void {
    this.tone(587.33, 0.11, 'sine', 0.075, 0);
    this.tone(880, 0.14, 'triangle', 0.06, 0.055);
    this.tone(1174.66, 0.22, 'sine', 0.05, 0.11);
  }

  public playError(): void {
    this.tone(210, 0.12, 'sawtooth', 0.065, 0, 155);
    this.tone(165, 0.16, 'sawtooth', 0.055, 0.11, 120);
  }

  public playTimerDone(): void {
    this.tone(784, 0.16, 'sine', 0.1, 0);
    this.tone(1046.5, 0.16, 'sine', 0.1, 0.18);
    this.tone(1318.5, 0.3, 'triangle', 0.095, 0.36);
  }

  public playArLockBeep(): void {
    this.tone(1180, 0.055, 'sine', 0.08, 0, 1520);
    this.tone(1760, 0.11, 'triangle', 0.065, 0.06, 1760);
  }

  public playLaserSweep(): void {
    this.tone(360, 0.24, 'sawtooth', 0.032, 0, 1420);
    this.tone(1420, 0.22, 'sine', 0.045, 0.22, 620);
  }

  public playSpeedCapture(): void {
    this.tone(720, 0.08, 'triangle', 0.07, 0, 1080);
    this.tone(1440, 0.14, 'sine', 0.07, 0.06, 1180);
  }

  public playVoiceAck(): void {
    this.tone(520, 0.06, 'sine', 0.06, 0, 740);
    this.tone(880, 0.08, 'sine', 0.05, 0.055, 1040);
  }

  public playProofSuccess(): void {
    this.tone(523.25, 0.12, 'triangle', 0.09, 0);
    this.tone(659.25, 0.12, 'triangle', 0.09, 0.08);
    this.tone(783.99, 0.14, 'sine', 0.095, 0.16);
    this.tone(1046.5, 0.34, 'sine', 0.1, 0.25);
    this.tone(1318.5, 0.28, 'triangle', 0.06, 0.32);
  }

  public playLockAlert(): void {
    this.tone(240, 0.18, 'sawtooth', 0.055, 0, 170);
    this.tone(190, 0.22, 'sawtooth', 0.05, 0.18, 130);
  }

  public playAlarmBurst(toneId: AlarmToneId): void {
    if (toneId === 'pulse') {
      this.tone(660, 0.13, 'square', 0.045, 0, 880);
      this.tone(660, 0.13, 'square', 0.045, 0.18, 880);
      this.tone(880, 0.2, 'sine', 0.085, 0.36, 660);
    } else if (toneId === 'chime') {
      this.tone(523.25, 0.34, 'sine', 0.09, 0);
      this.tone(659.25, 0.34, 'sine', 0.08, 0.16);
      this.tone(783.99, 0.48, 'triangle', 0.075, 0.32);
    } else {
      // radar
      this.tone(1120, 0.24, 'sine', 0.085, 0, 1480);
      this.tone(1480, 0.12, 'sine', 0.06, 0.28, 980);
    }
  }

  public startAlarmLoop(toneId: AlarmToneId): void {
    this.stopAlarmLoop();
    this.playAlarmBurst(toneId);
    if (typeof window === 'undefined') return;
    this.alarmLoopTimer = window.setInterval(() => {
      if (!this.muted) this.playAlarmBurst(toneId);
    }, 1250);
  }

  public stopAlarmLoop(): void {
    if (this.alarmLoopTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.alarmLoopTimer);
      this.alarmLoopTimer = null;
    }
  }
}

export const soundEngine = new SciFiSoundEngine();
