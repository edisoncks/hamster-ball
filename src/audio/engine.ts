import { STORAGE_KEYS } from '../core/config';
import { damp } from '../core/math';
import { compileSong, type CompiledNote, type CompiledSong } from './music/compiler';
import { SONGS } from './music/songs';
import { SfxPlayer, createNoiseBuffer } from './sfx';

export type MusicId = 'title' | 'pantry-press' | 'counter-push' | 'sunflower-spin' | 'results' | null;

export interface AudioDebugInfo {
  unlocked: boolean;
  /** AudioContext state: 'none' before unlock, then 'suspended' | 'running' | 'closed' ... */
  state: string;
  muted: boolean;
  song: string | null;
  /** True while the music look-ahead interval is alive. */
  scheduler: boolean;
  /** Total notes handed to the synth so far (grows while music plays). */
  notesScheduled: number;
  ctxTime: number;
  loopStart: number;
}

const MUSIC_GAIN = 0.52;
const SFX_GAIN = 0.9;
const MASTER_GAIN = 0.85;

function readStoredMute(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.mute) === '1';
  } catch {
    return false;
  }
}

/**
 * Web Audio engine: lazy AudioContext (created on the first user gesture),
 * music + SFX buses into a master gain, looped song scheduling from compiled
 * data songs, and the mute toggle persisted in localStorage.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private sfx: SfxPlayer | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private readonly compiled = new Map<string, CompiledSong>();
  private currentSongId: string | null = null;
  private musicTimer: number | null = null;
  private loopStart = 0;
  private notePointer = 0;
  private activeSong: CompiledSong | null = null;

  private mutedFlag: boolean;
  private duck = 1;
  private duckTarget = 1;
  private notesScheduled = 0;

  constructor() {
    this.mutedFlag = readStoredMute();
  }

  get unlocked(): boolean {
    return this.ctx !== null;
  }

  get muted(): boolean {
    return this.mutedFlag;
  }

  /** True once the AudioContext is unlocked and actually running. */
  get running(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  getDebugInfo(): AudioDebugInfo {
    return {
      unlocked: this.ctx !== null,
      state: this.ctx ? this.ctx.state : 'none',
      muted: this.mutedFlag,
      song: this.currentSongId,
      scheduler: this.musicTimer !== null,
      notesScheduled: this.notesScheduled,
      ctxTime: this.ctx ? Math.round(this.ctx.currentTime * 1000) / 1000 : 0,
      loopStart: Math.round(this.loopStart * 1000) / 1000,
    };
  }

  /**
   * Try to get the context running. Safe to call from any user-gesture handler
   * and on every gesture: browsers only allow resume() while activation is
   * active, so a failed attempt is retried by the next gesture.
   */
  private tryResume(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running') return;
    try {
      const p = ctx.resume() as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* some browsers throw synchronously when audio is blocked */
    }
  }

  /** Create/resume the AudioContext. Call from a user gesture handler. */
  unlock(): void {
    if (this.ctx) {
      this.tryResume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    // When the browser finally lets audio run (autoplay unlock, or a resume
    // that only took effect later), start the current song cleanly from the top.
    ctx.onstatechange = () => {
      if (!this.ctx || this.ctx.state !== 'running') return;
      const id = this.currentSongId;
      if (!id) return;
      if (!this.activeSong || this.musicTimer === null) {
        this.stopScheduler();
        this.startScheduler(id);
      } else {
        // re-anchor the loop so nothing is scheduled in the past
        this.loopStart = this.ctx.currentTime + 0.08;
        this.notePointer = 0;
      }
    };

    this.master = ctx.createGain();
    this.master.gain.value = this.mutedFlag ? 0 : MASTER_GAIN;
    this.master.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = MUSIC_GAIN;
    this.musicBus.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = SFX_GAIN;
    this.sfxBus.connect(this.master);

    this.noiseBuffer = createNoiseBuffer(ctx, 1);
    this.sfx = new SfxPlayer(ctx, this.sfxBus);
    this.sfx.startRolling();

    if (this.currentSongId) this.startScheduler(this.currentSongId);
    this.tryResume();
  }

  setMuted(muted: boolean): void {
    this.mutedFlag = muted;
    try {
      localStorage.setItem(STORAGE_KEYS.mute, muted ? '1' : '0');
    } catch {
      /* storage may be unavailable */
    }
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, this.ctx.currentTime, 0.02);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.mutedFlag);
    return this.mutedFlag;
  }

  // --- music ------------------------------------------------------------------

  /** Switch the looping song (null stops music). Idempotent for the same id. */
  playMusic(id: MusicId): void {
    if (id === this.currentSongId) return;
    this.stopScheduler();
    this.currentSongId = id;
    if (id && this.ctx) this.startScheduler(id);
  }

  /** Lower the music bus while results screens are up. */
  setDuck(ducked: boolean): void {
    this.duckTarget = ducked ? 0.35 : 1;
  }

  private getCompiled(id: string): CompiledSong | null {
    let song = this.compiled.get(id);
    if (!song) {
      const def = SONGS[id];
      if (!def) return null;
      song = compileSong(def);
      this.compiled.set(id, song);
    }
    return song;
  }

  private startScheduler(id: string): void {
    this.stopScheduler();
    const ctx = this.ctx;
    if (!ctx) return;
    const song = this.getCompiled(id);
    if (!song) return;
    this.activeSong = song;
    this.loopStart = ctx.currentTime + 0.08;
    this.notePointer = 0;
    // While the context is suspended its clock is frozen; onstatechange starts
    // ticking as soon as it becomes running.
    if (ctx.state !== 'running') return;
    this.beginTicking(id);
  }

  private beginTicking(id: string): void {
    const tick = (): void => {
      if (!this.ctx || !this.activeSong || this.currentSongId !== id) return;
      if (this.ctx.state !== 'running') return;
      this.scheduleAhead(this.ctx, this.activeSong);
    };
    tick();
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = window.setInterval(tick, 55);
  }

  private stopScheduler(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.activeSong = null;
  }

  private scheduleAhead(ctx: AudioContext, song: CompiledSong): void {
    const horizon = ctx.currentTime + 0.28;
    // Recover if the tab was throttled and the loop fell far behind.
    if (this.loopStart + song.loopSeconds < ctx.currentTime - 0.5) {
      this.loopStart = ctx.currentTime + 0.06;
      this.notePointer = 0;
    }
    let guard = 0;
    while (guard++ < 256) {
      if (this.notePointer >= song.notes.length) {
        this.loopStart += song.loopSeconds;
        this.notePointer = 0;
      }
      const note = song.notes[this.notePointer];
      const when = this.loopStart + note.time;
      if (when > horizon) break;
      if (when >= ctx.currentTime - 0.02) this.scheduleNote(ctx, note, when);
      this.notePointer++;
    }
  }

  private scheduleNote(ctx: AudioContext, note: CompiledNote, when: number): void {
    const bus = this.musicBus;
    if (!bus) return;
    this.notesScheduled++;
    const peak = note.gain * note.vel * 0.62;

    if (note.wave === 'drum') {
      this.scheduleDrum(ctx, bus, note.midi, when, peak);
      return;
    }

    if (note.wave === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 440 * Math.pow(2, (note.midi - 69) / 12);
      filter.Q.value = 1.2;
      const g = ctx.createGain();
      const dur = Math.max(0.06, note.decay > 0 ? Math.min(note.decay, note.dur + note.decay * 0.3) : note.dur);
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(peak, when + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(bus);
      src.start(when, 0.1);
      src.stop(when + dur + 0.03);
      return;
    }

    const osc = ctx.createOscillator();
    osc.type = note.wave;
    osc.frequency.setValueAtTime(440 * Math.pow(2, (note.midi - 69) / 12), when);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), when + 0.012);
    let end: number;
    if (note.decay > 0) {
      end = when + Math.max(0.07, Math.min(note.decay, note.dur + note.decay * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, end);
    } else {
      const hold = when + Math.max(0.03, note.dur * 0.82);
      g.gain.setValueAtTime(Math.max(0.0002, peak), hold);
      end = when + note.dur + 0.09;
      g.gain.exponentialRampToValueAtTime(0.0001, end);
    }
    osc.connect(g);
    g.connect(bus);
    osc.start(when);
    osc.stop(end + 0.03);
  }

  private scheduleDrum(ctx: AudioContext, bus: AudioNode, midi: number, when: number, peak: number): void {
    const noise = (dur: number, filterType: BiquadFilterType, freq: number, gain: number): void => {
      if (!this.noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), when + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(bus);
      src.start(when, 0.3);
      src.stop(when + dur + 0.03);
    };
    const tone = (type: OscillatorType, f0: number, f1: number, dur: number, gain: number): void => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, when);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), when + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), when + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      osc.connect(g);
      g.connect(bus);
      osc.start(when);
      osc.stop(when + dur + 0.03);
    };
    switch (midi) {
      case 36: // kick
        tone('sine', 135, 46, 0.16, peak * 1.1);
        break;
      case 38: // snare
        noise(0.13, 'bandpass', 1700, peak * 0.9);
        tone('triangle', 185, 140, 0.07, peak * 0.5);
        break;
      case 37: // rim
        tone('square', 880, 620, 0.035, peak * 0.5);
        break;
      case 42: // hat
        noise(0.045, 'highpass', 6800, peak * 0.55);
        break;
      case 46: // open hat
        noise(0.16, 'highpass', 6000, peak * 0.55);
        break;
      case 45: // tom
        tone('sine', 190, 95, 0.16, peak);
        break;
      case 48:
        tone('sine', 150, 78, 0.18, peak);
        break;
      case 50:
        tone('sine', 120, 62, 0.2, peak);
        break;
      default:
        noise(0.08, 'bandpass', 1000, peak * 0.7);
        break;
    }
  }

  // --- per-frame mixer update -------------------------------------------------

  update(dt: number, playerSpeed: number): void {
    this.sfx?.updateRolling(playerSpeed);
    if (this.musicBus && this.ctx) {
      const next = damp(this.duck, this.duckTarget, 6, dt);
      if (Math.abs(next - this.duck) > 0.001) {
        this.duck = next;
        this.musicBus.gain.setTargetAtTime(MUSIC_GAIN * this.duck, this.ctx.currentTime, 0.05);
      }
    }
  }

  // --- SFX passthroughs -------------------------------------------------------

  impact(speed: number): void {
    this.sfx?.impact(speed);
  }
  dash(): void {
    this.sfx?.dash();
  }
  countdown(step: number): void {
    this.sfx?.countdown(step);
  }
  ko(): void {
    this.sfx?.ko();
  }
  respawn(): void {
    this.sfx?.respawn();
  }
  slam(): void {
    this.sfx?.slam();
  }
  ramHiss(): void {
    this.sfx?.ramHiss();
  }
  ramClank(): void {
    this.sfx?.ramClank();
  }
  sweep(): void {
    this.sfx?.sweep();
  }
  creak(): void {
    this.sfx?.creak();
  }
  horn(): void {
    this.sfx?.horn();
  }
  click(): void {
    this.sfx?.click();
  }
  fanfare(): void {
    this.sfx?.fanfare();
  }
  startHum(): void {
    this.sfx?.startHum();
  }
  stopHum(): void {
    this.sfx?.stopHum();
  }

  dispose(): void {
    this.stopScheduler();
    this.sfx?.stopRolling();
    this.sfx?.stopHum();
    if (this.ctx) this.ctx.onstatechange = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}
