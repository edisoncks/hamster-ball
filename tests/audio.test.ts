import { describe, expect, it } from 'vitest';
import {
  MIDI_MAX,
  MIDI_MIN,
  compileSong,
  songLoopSeconds,
  songStepSeconds,
  songTotalSteps,
  validateSong,
} from '../src/audio/music/compiler';
import { SONGS, SONG_IDS } from '../src/audio/music/songs';
import * as sfx from '../src/audio/sfx';

describe('music definitions and compiler', () => {
  it('provides title, results and one theme per stage', () => {
    expect(SONG_IDS.slice().sort()).toEqual(['counter-push', 'pantry-press', 'results', 'sunflower-spin', 'title']);
    for (const id of SONG_IDS) {
      expect(SONGS[id].id).toBe(id);
      expect(SONGS[id].title.length).toBeGreaterThan(2);
    }
  });

  it('validates every song: bar lengths, loop lengths, note ranges', () => {
    for (const id of SONG_IDS) {
      const song = SONGS[id];
      expect(validateSong(song)).toEqual([]);
      const compiled = compileSong(song);
      const steps = songTotalSteps(song);
      expect(steps % song.beatsPerBar).toBe(0);
      expect(steps / song.stepsPerBeat / song.beatsPerBar).toBe(song.bars);
      // loop length equals bars * beats * 60 / bpm
      expect(compiled.loopSeconds).toBeCloseTo((song.bars * song.beatsPerBar * 60) / song.bpm, 9);
      expect(compiled.loopSeconds).toBeCloseTo(songLoopSeconds(song), 9);
      expect(compiled.loopSeconds).toBeGreaterThan(4);
      expect(compiled.loopSeconds).toBeLessThan(45);
      expect(compiled.stepSeconds).toBeCloseTo(songStepSeconds(song), 12);
      expect(compiled.notes.length).toBeGreaterThan(12);
      for (const n of compiled.notes) {
        expect(n.time).toBeGreaterThanOrEqual(0);
        expect(n.time).toBeLessThan(compiled.loopSeconds);
        expect(n.time + n.dur).toBeLessThanOrEqual(compiled.loopSeconds + 1e-9);
        expect(n.midi).toBeGreaterThanOrEqual(MIDI_MIN);
        expect(n.midi).toBeLessThanOrEqual(MIDI_MAX);
        expect(n.vel).toBeGreaterThan(0);
        expect(n.vel).toBeLessThanOrEqual(1);
        expect(n.gain).toBeGreaterThan(0);
        expect(n.gain).toBeLessThanOrEqual(1);
      }
      for (let i = 1; i < compiled.notes.length; i++) {
        expect(compiled.notes[i].time).toBeGreaterThanOrEqual(compiled.notes[i - 1].time);
      }
    }
  });

  it('gives the three stage themes distinct characters', () => {
    expect(SONGS['pantry-press'].bpm).toBe(112);
    expect(SONGS['counter-push'].bpm).toBe(120);
    expect(SONGS['sunflower-spin'].beatsPerBar).toBe(3);
    expect(SONGS['sunflower-spin'].bpm).toBe(150);
    const bpms = new Set(SONG_IDS.map((id) => SONGS[id].bpm));
    expect(bpms.size).toBeGreaterThanOrEqual(4);
    // percussion only appears in drum tracks
    for (const id of SONG_IDS) {
      for (const track of SONGS[id].tracks) {
        if (track.wave !== 'drum') {
          for (const note of track.notes) expect(note.midi).toBeGreaterThanOrEqual(36);
        }
      }
    }
  });

  it('rejects invalid songs', () => {
    const bad = {
      id: 'bad',
      title: 'Bad',
      bpm: 500,
      beatsPerBar: 4,
      stepsPerBeat: 2,
      bars: 1,
      tracks: [],
    };
    expect(validateSong(bad).length).toBeGreaterThan(0);
    expect(() => compileSong(bad)).toThrow();
    const base = {
      id: 'x',
      title: 'x',
      bpm: 100,
      beatsPerBar: 4,
      stepsPerBeat: 2,
      bars: 1,
      tracks: [{ name: 't', wave: 'sine' as const, gain: 0.5, notes: [{ step: 0, midi: 60, len: 1 }] }],
    };
    expect(validateSong(base)).toEqual([]);
    const crossing = { ...base, tracks: [{ ...base.tracks[0], notes: [{ step: 7, midi: 60, len: 2 }] }] };
    expect(validateSong(crossing).some((e) => e.includes('loop boundary'))).toBe(true);
    const badMidi = { ...base, tracks: [{ ...base.tracks[0], notes: [{ step: 0, midi: 20, len: 1 }] }] };
    expect(validateSong(badMidi).some((e) => e.includes('midi'))).toBe(true);
    const badGain = { ...base, tracks: [{ ...base.tracks[0], gain: 0 }] };
    expect(validateSong(badGain).some((e) => e.includes('gain'))).toBe(true);
    const badVel = { ...base, tracks: [{ ...base.tracks[0], notes: [{ step: 0, midi: 60, len: 1, vel: 2 }] }] };
    expect(validateSong(badVel).some((e) => e.includes('vel'))).toBe(true);
  });

  it('compileSong is pure and deterministic', () => {
    const a = compileSong(SONGS['pantry-press']);
    const b = compileSong(SONGS['pantry-press']);
    expect(a).toEqual(b);
    expect(a.notes[0]).toHaveProperty('wave');
    expect(a.notes[0]).toHaveProperty('time');
  });
});

describe('SFX parameter builders (pure, no AudioContext)', () => {
  it('impact parameters scale with closing speed', () => {
    const slow = sfx.impactParams(2);
    const fast = sfx.impactParams(12);
    expect(fast.gain).toBeGreaterThan(slow.gain);
    expect(fast.freq).toBeLessThan(slow.freq);
    expect(fast.dur).toBeGreaterThan(slow.dur);
    expect(sfx.impactParams(0)).toEqual(sfx.impactParams(0));
    expect(sfx.impactParams(1000).gain).toBeLessThanOrEqual(1);
    expect(sfx.impactParams(-5).gain).toBeGreaterThan(0);
    expect(sfx.impactParams(12)).toEqual(sfx.impactParams(12));
  });

  it('countdown: GO is higher and longer than the 3-2-1 beeps', () => {
    const three = sfx.countdownBeepParams(3);
    const one = sfx.countdownBeepParams(1);
    const go = sfx.countdownBeepParams(0);
    expect(three).toEqual(one);
    expect(go.freq).toBeGreaterThan(three.freq);
    expect(go.dur).toBeGreaterThan(three.dur);
  });

  it('rolling rumble layers with speed', () => {
    const still = sfx.rollingParams(0);
    const mid = sfx.rollingParams(4);
    const top = sfx.rollingParams(8.5);
    expect(still.gain).toBe(0);
    expect(mid.gain).toBeGreaterThan(0);
    expect(top.gain).toBeGreaterThan(mid.gain);
    expect(top.cutoff).toBeGreaterThan(mid.cutoff);
    expect(sfx.rollingParams(50).gain).toBeLessThanOrEqual(0.22 + 1e-9);
  });

  it('all builders return finite in-range parameters', () => {
    const builders = [
      sfx.dashParams(),
      sfx.koParams(),
      sfx.respawnParams(),
      sfx.slamParams(),
      sfx.ramParams(),
      sfx.sweepParams(),
      sfx.creakParams(),
      sfx.tickParams(),
      sfx.hornParams(),
      sfx.clickParams(),
      sfx.fanfareParams(),
      sfx.humParams(),
    ];
    for (const p of builders) {
      for (const v of Object.values(p)) {
        if (Array.isArray(v)) {
          v.forEach((x) => {
            expect(Number.isFinite(x)).toBe(true);
            expect(x).toBeGreaterThan(50);
            expect(x).toBeLessThan(4000);
          });
        } else {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThan(0);
          expect(v).toBeLessThan(5000);
        }
      }
    }
    expect(sfx.respawnParams().notes).toHaveLength(3);
    expect(sfx.fanfareParams().notes.length).toBeGreaterThan(3);
  });
});
