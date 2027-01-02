import { buildShapePreset, clampHz, getRingtone, rampGainAt, type ToneShapeId } from './ringtones';
import { VIBRATION_PATTERNS, type VibrationPatternId } from './audioSettings';
import type { AlarmToneId } from './types';

export interface AlarmSoundOptions {
  /** 0..1 */
  volume?: number;
  /** burst repeat period in ms; defaults to the preset's own cadence */
  cadenceMs?: number;
  /** fade-up window in ms; 0 = instant full volume */
  rampMs?: number;
  /** skip the tone entirely and only buzz */
  vibrateOnly?: boolean;
  vibration?: VibrationPatternId;
  /** generate from the Hz slider + shape instead of a library preset */
  shape?: ToneShapeId;
  hz?: number;
}

class SciFiSoundEngine {
  private ctx: AudioContext | null = null;
  /** UI clicks/toggles only. Must never affect whether an alarm can be heard. */
  private uiSfxMuted = false;
  /** the explicit, visible "Silence alarms" switch — the only thing that mutes alarms */
  private alarmSilenced = false;
  private alarmLoopTimer: number | null = null;
  private alarmBurstIndex = 0;
  private alarmLoopSource: string | null = null;
  private alarmLoopOpts: AlarmSoundOptions | null = null;
  private customEl: HTMLAudioElement | null = null;

  /** Kept for call-site compatibility: this is now UI-SFX mute, alarms stay audible. */
  public setMuted(next: boolean): void {
    this.setUiMuted(next);
  }

  public setUiMuted(next: boolean): void {
    this.uiSfxMuted = next;
  }

  public isMuted(): boolean {
    return this.uiSfxMuted;
  }

  public setAlarmSilenced(next: boolean): void {
    this.alarmSilenced = next;
    if (next) this.stopAlarmLoop();
  }

  public isAlarmSilenced(): boolean {
    return this.alarmSilenced;
  }

  private ensureCtx(forAlarm = false): AudioContext | null {
    if (forAlarm ? this.alarmSilenced : this.uiSfxMuted) return null;
    if (typeof window === 'undefined') return null;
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
    forAlarm = false,
  ): void {
    const ctx = this.ensureCtx(forAlarm);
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

  /**
   * Play one burst of a ringtone. Accepts any library id, `shape-*` generator id or
   * legacy 'pulse' | 'chime' | 'radar' — unknown ids degrade to the default preset
   * rather than going silent.
   */
  public playAlarmBurst(toneId: AlarmToneId, opts: AlarmSoundOptions = {}): void {
    if (this.alarmSilenced) return;
    const source = opts.shape && toneId.startsWith('shape-')
      ? buildShapePreset(opts.shape, clampHz(opts.hz ?? 880), toneId)
      : getRingtone(toneId);
    const volume = Math.min(1, Math.max(0, opts.volume ?? 0.85));
    const ramp = Math.min(1, Math.max(0, opts.rampMs ?? source.rampMs));
    const gain = rampGainAt(this.alarmBurstIndex, ramp, opts.cadenceMs ?? source.cadenceMs);
    // WebAudio sums oscillators, so scale the per-partial gain instead of 1.0 to avoid clipping
    const scale = Math.min(1, volume * gain) * 0.9;
    for (const wave of source.waves) {
      this.tone(
        wave.hz,
        wave.durMs / 1000,
        wave.type,
        Math.min(0.24, wave.gain * scale * 0.28),
        wave.startMs / 1000,
        wave.endHz,
        true,
      );
    }
    if (opts.vibration && opts.vibration !== 'off') this.vibrate(opts.vibration);
  }

  public vibrate(patternId: VibrationPatternId): void {
    const def = VIBRATION_PATTERNS.find((v) => v.id === patternId);
    if (!def || def.pattern.length === 0) return;
    try {
      navigator.vibrate?.(def.pattern);
    } catch {
      // unsupported outside Android/Chrome
    }
  }

  public startAlarmLoop(toneId: AlarmToneId, opts: AlarmSoundOptions = {}): void {
    this.stopAlarmLoop();
    if (this.alarmSilenced) return;
    const source = getRingtone(toneId);
    const cadence = Math.max(250, Math.min(8000, opts.cadenceMs ?? source.cadenceMs));
    this.alarmBurstIndex = 0;
    this.alarmLoopSource = toneId;
    this.alarmLoopOpts = opts;
    if (opts.vibrateOnly) this.vibrate(opts.vibration ?? 'only');
    else this.playAlarmBurst(toneId, opts);
    if (typeof window === 'undefined') return;
    this.alarmLoopTimer = window.setInterval(() => {
      if (this.alarmSilenced) return;
      this.alarmBurstIndex += 1;
      if (!opts.vibrateOnly) this.playAlarmBurst(toneId, opts);
      if (opts.vibration && opts.vibration !== 'off') this.vibrate(opts.vibration);
    }, cadence);
  }

  /**
   * Ring a user's own sound file/recording while the app is open. Phase 14B hands the
   * same blob to the Android service so it also rings with the app closed.
   */
  public startMediaLoop(url: string, opts: { volume?: number; cadenceMs?: number; rampMs?: number } = {}): void {
    this.stopAlarmLoop();
    this.stopMediaLoop();
    if (this.alarmSilenced || typeof window === 'undefined') return;
    try {
      const el = new window.Audio(url);
      el.loop = true;
      el.volume = Math.min(1, Math.max(0, opts.volume ?? 0.9));
      void el.play().catch(() => undefined);
      this.customEl = el;
      this.alarmLoopSource = 'custom-media';
    } catch {
      this.customEl = null;
    }
  }

  public stopMediaLoop(): void {
    if (this.customEl) {
      try {
        this.customEl.pause();
        this.customEl.src = '';
      } catch {
        // ignore teardown errors
      }
      this.customEl = null;
    }
    if (this.alarmLoopSource === 'custom-media') this.alarmLoopSource = null;
  }

  public getAlarmLoopSource(): string | null {
    return this.alarmLoopSource;
  }

  public stopAlarmLoop(): void {
    this.stopMediaLoop();
    this.alarmLoopSource = null;
    this.alarmLoopOpts = null;
    this.alarmBurstIndex = 0;
    if (this.alarmLoopTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.alarmLoopTimer);
      this.alarmLoopTimer = null;
    }
  }
}

export const soundEngine = new SciFiSoundEngine();
