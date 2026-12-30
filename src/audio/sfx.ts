import { clamp01, lerp } from '../core/math';

/**
 * Pure parameter builders for every synthesized sound effect. These are
 * deterministic functions of their inputs and are covered by unit tests.
 */

export interface ImpactParams {
  freq: number;
  gain: number;
  dur: number;
}

export function impactParams(closingSpeed: number): ImpactParams {
  const k = clamp01(closingSpeed / 14);
  return { freq: lerp(230, 80, k), gain: lerp(0.22, 0.95, k), dur: lerp(0.07, 0.2, k) };
}

export function dashParams(): { dur: number; freqStart: number; freqEnd: number; gain: number } {
  return { dur: 0.24, freqStart: 1100, freqEnd: 260, gain: 0.5 };
}

export function countdownBeepParams(step: number): { freq: number; dur: number; gain: number } {
  return step <= 0 ? { freq: 880, dur: 0.34, gain: 0.62 } : { freq: 440, dur: 0.15, gain: 0.45 };
}

export function koParams(): { popStart: number; popEnd: number; popDur: number; cheerDur: number; gain: number } {
  return { popStart: 220, popEnd: 660, popDur: 0.14, cheerDur: 0.65, gain: 0.55 };
}

export function respawnParams(): { notes: number[]; noteDur: number; gap: number; gain: number } {
  return { notes: [523.25, 659.25, 783.99], noteDur: 0.16, gap: 0.07, gain: 0.3 };
}

export function slamParams(): { thudFreq: number; thudDur: number; gain: number; noiseGain: number } {
  return { thudFreq: 70, thudDur: 0.35, gain: 0.95, noiseGain: 0.4 };
}

export function ramParams(): {
  hissDur: number;
  hissGain: number;
  clankFreq: number;
  clankDur: number;
  clankGain: number;
} {
  return { hissDur: 0.5, hissGain: 0.28, clankFreq: 620, clankDur: 0.22, clankGain: 0.55 };
}

export function sweepParams(): { dur: number; freqStart: number; freqEnd: number; gain: number } {
  return { dur: 0.3, freqStart: 320, freqEnd: 900, gain: 0.4 };
}

export function creakParams(): { freqStart: number; freqEnd: number; dur: number; gain: number } {
  return { freqStart: 180, freqEnd: 120, dur: 0.45, gain: 0.11 };
}

export function tickParams(): { freq: number; dur: number; gain: number } {
  return { freq: 740, dur: 0.05, gain: 0.2 };
}

export function hornParams(): { freqA: number; freqB: number; dur: number; gain: number } {
  return { freqA: 155.56, freqB: 233.08, dur: 0.9, gain: 0.34 };
}

export function clickParams(): { freq: number; dur: number; gain: number } {
  return { freq: 620, dur: 0.05, gain: 0.22 };
}

export function fanfareParams(): { notes: number[]; noteDur: number; gap: number; gain: number } {
  return { notes: [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5], noteDur: 0.22, gap: 0.05, gain: 0.4 };
}

export function rollingParams(speed: number): { gain: number; cutoff: number } {
  const k = clamp01(speed / 8.5);
  return { gain: k * 0.22, cutoff: 160 + k * 280 };
}

export function humParams(): { freqA: number; freqB: number; gain: number; cutoff: number } {
  return { freqA: 55, freqB: 110.4, gain: 0.06, cutoff: 240 };
}

/** Shared white-noise buffer for noise-based voices. */
export function createNoiseBuffer(ctx: BaseAudioContext, seconds = 2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x1234567;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = (seed / 4294967296) * 2 - 1;
  }
  return buffer;
}

/** Synthesizes every game sound effect into a destination node. */
export class SfxPlayer {
  private readonly ctx: AudioContext;
  private dest: AudioNode;
  private readonly noiseBuffer: AudioBuffer;
  private noiseOffset = 0;
  private rollSrc: AudioBufferSourceNode | null = null;
  private rollFilter: BiquadFilterNode | null = null;
  private rollGain: GainNode | null = null;
  private humOscA: OscillatorNode | null = null;
  private humOscB: OscillatorNode | null = null;
  private humGain: GainNode | null = null;

  constructor(ctx: AudioContext, dest: AudioNode) {
    this.ctx = ctx;
    this.dest = dest;
    this.noiseBuffer = createNoiseBuffer(ctx);
  }

  private now(): number {
    return this.ctx.currentTime;
  }

  private tone(type: OscillatorType, f0: number, f1: number, when: number, dur: number, peak: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), when);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(this.dest);
    osc.start(when);
    osc.stop(when + dur + 0.03);
  }

  private noise(
    when: number,
    dur: number,
    peak: number,
    type: BiquadFilterType,
    f0: number,
    f1: number,
    q = 0.9,
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(f0, when);
    if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), when + Math.min(0.02, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.dest);
    this.noiseOffset = (this.noiseOffset + 0.37) % 1.5;
    src.start(when, this.noiseOffset);
    src.stop(when + dur + 0.05);
  }

  impact(closingSpeed: number): void {
    if (closingSpeed < 0.5) return;
    const p = impactParams(closingSpeed);
    const t = this.now();
    this.tone('sine', p.freq * 1.5, p.freq * 0.55, t, p.dur, p.gain);
    this.noise(t, 0.05, p.gain * 0.28, 'lowpass', 900, 380);
  }

  dash(): void {
    const p = dashParams();
    const t = this.now();
    this.noise(t, p.dur, p.gain, 'bandpass', p.freqStart, p.freqEnd, 1.6);
    this.tone('triangle', 300, 520, t, 0.12, 0.12);
  }

  countdown(step: number): void {
    const p = countdownBeepParams(step);
    const t = this.now();
    this.tone('sine', p.freq, p.freq, t, p.dur, p.gain);
    this.tone('triangle', p.freq * 2, p.freq * 2, t, p.dur * 0.6, p.gain * 0.3);
  }

  ko(): void {
    const p = koParams();
    const t = this.now();
    this.tone('sine', p.popStart, p.popEnd, t, p.popDur, p.gain);
    this.noise(t + 0.04, p.cheerDur, 0.24, 'bandpass', 1500, 850, 0.7);
    this.tone('triangle', 520, 780, t + 0.07, 0.3, 0.16);
  }

  respawn(): void {
    const p = respawnParams();
    const t = this.now();
    p.notes.forEach((f, i) => {
      const when = t + i * p.gap;
      this.tone('sine', f, f, when, p.noteDur, p.gain);
      this.tone('triangle', f * 2, f * 2, when, p.noteDur * 0.6, p.gain * 0.35);
    });
  }

  slam(): void {
    const p = slamParams();
    const t = this.now();
    this.tone('sine', p.thudFreq * 2.4, p.thudFreq * 0.6, t, p.thudDur, p.gain);
    this.noise(t, 0.3, p.noiseGain, 'lowpass', 700, 140);
    this.tone('square', p.thudFreq, p.thudFreq * 0.7, t, 0.12, 0.2);
  }

  ramHiss(): void {
    const p = ramParams();
    const t = this.now();
    this.noise(t, p.hissDur, p.hissGain, 'highpass', 2200, 3600);
    this.tone('sawtooth', 90, 140, t, p.hissDur * 0.7, 0.07);
  }

  ramClank(): void {
    const p = ramParams();
    const t = this.now();
    this.tone('square', p.clankFreq, p.clankFreq * 0.82, t, p.clankDur * 0.6, p.clankGain * 0.5);
    this.tone('triangle', p.clankFreq * 2, p.clankFreq * 1.55, t, p.clankDur, p.clankGain * 0.5);
    this.noise(t, 0.1, 0.24, 'bandpass', 1800, 900, 1.4);
  }

  sweep(): void {
    const p = sweepParams();
    this.noise(this.now(), p.dur, p.gain, 'bandpass', p.freqStart, p.freqEnd, 2);
  }

  creak(): void {
    const c = creakParams();
    const k = tickParams();
    const t = this.now();
    this.tone('sawtooth', c.freqStart, c.freqEnd, t, c.dur, c.gain);
    this.tone('square', k.freq, k.freq, t, k.dur, k.gain);
    this.tone('square', k.freq * 1.5, k.freq * 1.5, t + c.dur * 0.55, k.dur, k.gain * 0.7);
  }

  horn(): void {
    const p = hornParams();
    const t = this.now();
    this.tone('sawtooth', p.freqA, p.freqA, t, p.dur, p.gain);
    this.tone('sawtooth', p.freqB, p.freqB, t, p.dur, p.gain * 0.75);
    this.tone('triangle', p.freqA * 2, p.freqA * 2, t, p.dur, p.gain * 0.4);
  }

  click(): void {
    const p = clickParams();
    this.tone('sine', p.freq, p.freq * 1.4, this.now(), p.dur, p.gain);
  }

  fanfare(): void {
    const p = fanfareParams();
    const t = this.now();
    p.notes.forEach((f, i) => {
      const when = t + i * (p.noteDur + p.gap);
      this.tone('triangle', f, f, when, p.noteDur, p.gain);
      this.tone('square', f / 2, f / 2, when, p.noteDur * 0.8, p.gain * 0.25);
    });
  }

  /** Looping rolling rumble layered with speed. */
  startRolling(): void {
    if (this.rollSrc) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.dest);
    src.start();
    this.rollSrc = src;
    this.rollFilter = filter;
    this.rollGain = g;
  }

  stopRolling(): void {
    if (!this.rollSrc) return;
    try {
      this.rollSrc.stop();
    } catch {
      /* already stopped */
    }
    this.rollSrc.disconnect();
    this.rollFilter?.disconnect();
    this.rollGain?.disconnect();
    this.rollSrc = null;
    this.rollFilter = null;
    this.rollGain = null;
  }

  updateRolling(speed: number): void {
    if (!this.rollGain || !this.rollFilter) return;
    const p = rollingParams(speed);
    const t = this.ctx.currentTime;
    this.rollGain.gain.setTargetAtTime(p.gain, t, 0.06);
    this.rollFilter.frequency.setTargetAtTime(p.cutoff, t, 0.08);
  }

  /** Low turntable hum for Sunflower Spin. */
  startHum(): void {
    if (this.humOscA) return;
    const p = humParams();
    const oscA = this.ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = p.freqA;
    const oscB = this.ctx.createOscillator();
    oscB.type = 'triangle';
    oscB.frequency.value = p.freqB;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.cutoff;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(g);
    g.connect(this.dest);
    oscA.start();
    oscB.start();
    g.gain.setTargetAtTime(p.gain, this.ctx.currentTime, 0.3);
    this.humOscA = oscA;
    this.humOscB = oscB;
    this.humGain = g;
  }

  stopHum(): void {
    if (!this.humOscA) return;
    const t = this.ctx.currentTime;
    this.humGain?.gain.setTargetAtTime(0.0001, t, 0.08);
    const a = this.humOscA;
    const b = this.humOscB;
    window.setTimeout(() => {
      try {
        a.stop();
        b?.stop();
      } catch {
        /* already stopped */
      }
    }, 400);
    this.humOscA = null;
    this.humOscB = null;
    this.humGain = null;
  }
}
