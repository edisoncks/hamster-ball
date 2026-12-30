/**
 * Tiny pure-data music format and compiler. Song definitions are plain data;
 * compilation checks every bar, loop length and note range without needing an
 * AudioContext, which keeps the music fully unit-testable.
 */

export type Wave = 'sine' | 'triangle' | 'square' | 'sawtooth' | 'noise' | 'drum';

export interface NoteDef {
  /** Step index within the loop (0 .. totalSteps - 1). */
  step: number;
  /** MIDI note number (36..96). For drums: 36 kick, 37 rim, 38 snare, 42 hat, 45/48/50 toms, 46 open hat. */
  midi: number;
  /** Length in steps (>= 1). Notes never cross the loop boundary. */
  len: number;
  /** Velocity 0..1 (default 0.8). */
  vel?: number;
}

export interface TrackDef {
  name: string;
  wave: Wave;
  /** Track gain 0..1. */
  gain: number;
  /** Optional short decay time (seconds) for plucked sounds; omit for sustain. */
  decay?: number;
  notes: readonly NoteDef[];
}

export interface SongDef {
  id: string;
  title: string;
  bpm: number;
  beatsPerBar: number;
  stepsPerBeat: number;
  bars: number;
  tracks: readonly TrackDef[];
}

export const MIDI_MIN = 36;
export const MIDI_MAX = 96;
export const VALID_WAVES: readonly Wave[] = ['sine', 'triangle', 'square', 'sawtooth', 'noise', 'drum'];

export function songTotalSteps(song: SongDef): number {
  return song.bars * song.beatsPerBar * song.stepsPerBeat;
}

export function songStepSeconds(song: SongDef): number {
  return 60 / song.bpm / song.stepsPerBeat;
}

export function songLoopSeconds(song: SongDef): number {
  return songTotalSteps(song) * songStepSeconds(song);
}

/** Returns a list of problems; an empty list means the song is valid. */
export function validateSong(song: SongDef): string[] {
  const errors: string[] = [];
  if (!song.id) errors.push('song id is empty');
  if (!Number.isFinite(song.bpm) || song.bpm < 40 || song.bpm > 220) errors.push(`${song.id}: bpm ${song.bpm} out of range 40..220`);
  if (!Number.isInteger(song.beatsPerBar) || song.beatsPerBar < 2 || song.beatsPerBar > 6) errors.push(`${song.id}: beatsPerBar must be 2..6`);
  if (!Number.isInteger(song.stepsPerBeat) || song.stepsPerBeat < 1 || song.stepsPerBeat > 4) errors.push(`${song.id}: stepsPerBeat must be 1..4`);
  if (!Number.isInteger(song.bars) || song.bars < 1 || song.bars > 32) errors.push(`${song.id}: bars must be 1..32`);
  if (song.tracks.length === 0) errors.push(`${song.id}: has no tracks`);
  const total = songTotalSteps(song);
  for (const track of song.tracks) {
    const tag = `${song.id}/${track.name}`;
    if (!VALID_WAVES.includes(track.wave)) errors.push(`${tag}: invalid wave ${track.wave}`);
    if (!(track.gain > 0 && track.gain <= 1)) errors.push(`${tag}: gain must be in (0, 1]`);
    if (track.notes.length === 0) errors.push(`${tag}: track has no notes`);
    if (track.decay !== undefined && !(track.decay > 0 && track.decay <= 8)) errors.push(`${tag}: decay out of range`);
    for (let i = 0; i < track.notes.length; i++) {
      const n = track.notes[i];
      if (!Number.isInteger(n.step) || n.step < 0 || n.step >= total) {
        errors.push(`${tag}[${i}]: step ${n.step} outside 0..${total - 1}`);
      }
      if (!Number.isInteger(n.len) || n.len < 1) errors.push(`${tag}[${i}]: len ${n.len} must be >= 1`);
      if (n.step + n.len > total) errors.push(`${tag}[${i}]: note crosses the loop boundary (${n.step}+${n.len} > ${total})`);
      if (!Number.isInteger(n.midi) || n.midi < MIDI_MIN || n.midi > MIDI_MAX) {
        errors.push(`${tag}[${i}]: midi ${n.midi} outside ${MIDI_MIN}..${MIDI_MAX}`);
      }
      if (n.vel !== undefined && !(n.vel >= 0 && n.vel <= 1)) errors.push(`${tag}[${i}]: vel out of range 0..1`);
    }
  }
  return errors;
}

export interface CompiledNote {
  /** Seconds from the start of the loop. */
  time: number;
  dur: number;
  midi: number;
  vel: number;
  wave: Wave;
  /** Track gain (0..1). */
  gain: number;
  /** Decay time in seconds; 0 means sustain for `dur`. */
  decay: number;
  track: string;
}

export interface CompiledSong {
  id: string;
  title: string;
  loopSeconds: number;
  totalSteps: number;
  stepSeconds: number;
  notes: CompiledNote[];
}

/** Validate and flatten a song into time-sorted notes for the sequencer. */
export function compileSong(song: SongDef): CompiledSong {
  const errors = validateSong(song);
  if (errors.length > 0) throw new Error(`Invalid song ${song.id}: ${errors.join('; ')}`);
  const stepSeconds = songStepSeconds(song);
  const notes: CompiledNote[] = [];
  for (const track of song.tracks) {
    for (const n of track.notes) {
      notes.push({
        time: n.step * stepSeconds,
        dur: n.len * stepSeconds,
        midi: n.midi,
        vel: n.vel ?? 0.8,
        wave: track.wave,
        gain: track.gain,
        decay: track.decay ?? 0,
        track: track.name,
      });
    }
  }
  notes.sort((a, b) => a.time - b.time || a.midi - b.midi);
  return {
    id: song.id,
    title: song.title,
    loopSeconds: songLoopSeconds(song),
    totalSteps: songTotalSteps(song),
    stepSeconds,
    notes,
  };
}
