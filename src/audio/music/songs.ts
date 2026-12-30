import type { NoteDef, SongDef } from './compiler';

/** Compact note constructor: n(step, midi, len, vel?). */
const n = (step: number, midi: number, len: number, vel?: number): NoteDef =>
  vel === undefined ? { step, midi, len } : { step, midi, len, vel };

/** Eighth-note arpeggio over a chord for one bar (one note per listed step). */
function arp(barStart: number, chord: readonly number[], steps: readonly number[], len: number, vel?: number): NoteDef[] {
  const pattern: NoteDef[] = [];
  for (let i = 0; i < steps.length; i++) {
    pattern.push(n(barStart + steps[i], chord[i % chord.length], len, vel));
  }
  return pattern;
}

/** Percussion hits for one bar: [stepOffset, midi, vel?][]. */
function barHits(barStart: number, hits: ReadonlyArray<readonly [number, number, number?]>): NoteDef[] {
  return hits.map(([off, midi, vel]) => n(barStart + off, midi, 1, vel));
}

function flat(parts: ReadonlyArray<readonly NoteDef[]>): NoteDef[] {
  const out: NoteDef[] = [];
  for (const p of parts) for (const note of p) out.push(note);
  return out;
}

// ---------------------------------------------------------------------------
// Title loop — "Toy-Box Sunrise" (96 bpm, 4/4, 8 bars)
// ---------------------------------------------------------------------------
const TITLE_CHORDS: readonly (readonly number[])[] = [
  [60, 64, 67], // C
  [57, 60, 64], // Am
  [53, 57, 60], // F
  [55, 59, 62], // G
  [60, 64, 67],
  [57, 60, 64],
  [53, 57, 60],
  [55, 59, 62],
];
const TITLE_BASS_ROOTS = [36, 45, 41, 43, 36, 45, 41, 43];

const titleSong: SongDef = {
  id: 'title',
  title: 'Toy-Box Sunrise',
  bpm: 96,
  beatsPerBar: 4,
  stepsPerBeat: 2,
  bars: 8,
  tracks: [
    {
      name: 'melody',
      wave: 'triangle',
      gain: 0.42,
      decay: 0.5,
      notes: [
        n(0, 72, 2), n(2, 76, 2), n(4, 79, 2), n(6, 76, 2),
        n(8, 81, 2), n(10, 79, 2), n(12, 76, 2), n(14, 74, 2),
        n(16, 72, 2), n(18, 74, 2), n(20, 76, 2), n(22, 79, 2),
        n(24, 76, 2), n(26, 74, 2), n(28, 72, 4),
        n(32, 79, 2), n(34, 81, 2), n(36, 84, 2), n(38, 81, 2),
        n(40, 79, 2), n(42, 76, 2), n(44, 74, 2), n(46, 76, 2),
        n(48, 72, 2), n(50, 76, 2), n(52, 74, 2), n(54, 71, 2),
        n(56, 72, 4), n(60, 76, 2), n(62, 79, 2),
      ],
    },
    {
      name: 'pluck',
      wave: 'sine',
      gain: 0.26,
      decay: 0.2,
      notes: flat(
        TITLE_CHORDS.map((chord, bar) =>
          arp(bar * 8, chord, [0, 1, 2, 3, 4, 5, 6, 7], 1, 0.55),
        ),
      ),
    },
    {
      name: 'bass',
      wave: 'triangle',
      gain: 0.4,
      notes: flat(
        TITLE_BASS_ROOTS.map((root, bar) => [
          n(bar * 8, root, 3),
          n(bar * 8 + 4, root, 3),
        ]),
      ),
    },
    {
      name: 'drums',
      wave: 'drum',
      gain: 0.42,
      notes: flat(
        Array.from({ length: 8 }, (_, bar) =>
          barHits(bar * 8, [
            [0, 36],
            [2, 42, 0.4],
            [4, 38, 0.55],
            [6, 42, 0.4],
          ]),
        ),
      ),
    },
  ],
};

// ---------------------------------------------------------------------------
// Pantry Press — "Pantry Pizzicato" (112 bpm, 4/4, 8 bars)
// ---------------------------------------------------------------------------
const PANTRY_CHORDS: readonly (readonly number[])[] = [
  [62, 66, 69], // D
  [64, 69, 73], // A7
  [59, 62, 66], // Bm
  [64, 69, 73], // A7
  [62, 66, 69],
  [64, 69, 73],
  [59, 62, 66],
  [64, 69, 73],
];
const PANTRY_BASS_ROOTS = [38, 45, 47, 43, 38, 45, 47, 43];

const pantrySong: SongDef = {
  id: 'pantry-press',
  title: 'Pantry Pizzicato',
  bpm: 112,
  beatsPerBar: 4,
  stepsPerBeat: 2,
  bars: 8,
  tracks: [
    {
      name: 'pizz',
      wave: 'triangle',
      gain: 0.5,
      decay: 0.16,
      notes: [
        n(0, 74, 1), n(1, 78, 1), n(2, 81, 1), n(3, 78, 1), n(4, 74, 1), n(6, 81, 2),
        n(8, 79, 1), n(9, 78, 1), n(10, 76, 1), n(11, 74, 1), n(12, 76, 1), n(14, 73, 2),
        n(16, 74, 1), n(17, 78, 1), n(18, 81, 1), n(19, 83, 1), n(20, 81, 1), n(22, 78, 2),
        n(24, 76, 1), n(25, 74, 1), n(26, 73, 1), n(27, 71, 1), n(28, 73, 4),
        n(32, 74, 1), n(33, 78, 1), n(34, 81, 1), n(35, 78, 1), n(36, 74, 1), n(38, 81, 2),
        n(40, 79, 1), n(41, 78, 1), n(42, 76, 1), n(43, 74, 1), n(44, 76, 1), n(46, 73, 2),
        n(48, 74, 1), n(49, 78, 1), n(50, 81, 1), n(51, 83, 1), n(52, 81, 1), n(54, 78, 2),
        n(56, 74, 2), n(58, 78, 1), n(59, 81, 1), n(60, 74, 4),
      ],
    },
    {
      name: 'marimba',
      wave: 'sine',
      gain: 0.26,
      decay: 0.17,
      notes: flat(
        PANTRY_CHORDS.map((chord, bar) =>
          arp(bar * 8, [chord[1], chord[2], chord[0] + 12, chord[2]], [1, 3, 5, 7], 1, 0.6),
        ),
      ),
    },
    {
      name: 'bass',
      wave: 'triangle',
      gain: 0.42,
      decay: 0.35,
      notes: flat(
        PANTRY_BASS_ROOTS.map((root, bar) => [
          n(bar * 8, root, 1),
          n(bar * 8 + 2, root + 7, 1),
          n(bar * 8 + 4, root, 1),
          n(bar * 8 + 6, root + 7, 1),
        ]),
      ),
    },
    {
      name: 'kitchen',
      wave: 'drum',
      gain: 0.32,
      notes: flat(
        Array.from({ length: 8 }, (_, bar) =>
          barHits(bar * 8, [
            [0, 36, 0.6],
            [2, 42, 0.32],
            [4, 37, 0.36],
            [6, 42, 0.32],
          ]),
        ),
      ),
    },
  ],
};

// ---------------------------------------------------------------------------
// Counter Push — "Counter March" (120 bpm, 4/4, 8 bars)
// ---------------------------------------------------------------------------
const COUNTER_ROOTS = [48, 48, 44, 44, 39, 39, 43, 43];

const counterSong: SongDef = {
  id: 'counter-push',
  title: 'Counter March',
  bpm: 120,
  beatsPerBar: 4,
  stepsPerBeat: 2,
  bars: 8,
  tracks: [
    {
      name: 'drums',
      wave: 'drum',
      gain: 0.55,
      notes: [
        ...flat(
          Array.from({ length: 7 }, (_, bar) =>
            barHits(bar * 8, [
              [0, 36],
              [1, 42, 0.28],
              [2, 38],
              [3, 42, 0.28],
              [4, 36],
              [5, 42, 0.28],
              [6, 38],
              [7, 42, 0.28],
            ]),
          ),
        ),
        ...barHits(56, [
          [0, 36],
          [4, 36],
        ]),
        ...Array.from({ length: 8 }, (_, i) => n(56 + i, 38, 1, 0.35 + i * 0.06)),
      ],
    },
    {
      name: 'bass',
      wave: 'square',
      gain: 0.28,
      notes: flat(
        COUNTER_ROOTS.map((root, bar) => {
          const r = root;
          const pattern = [r, r, r + 12, r, r, r, r + 7, r];
          return pattern.map((m, i) => n(bar * 8 + i, m, 1, 0.7));
        }),
      ),
    },
    {
      name: 'march',
      wave: 'triangle',
      gain: 0.42,
      notes: [
        n(0, 72, 2), n(2, 75, 2), n(4, 79, 2), n(6, 77, 2),
        n(8, 79, 2), n(10, 77, 2), n(12, 75, 2), n(14, 74, 2),
        n(16, 80, 2), n(18, 79, 2), n(20, 75, 2), n(22, 72, 2),
        n(24, 72, 4), n(28, 74, 2), n(30, 75, 2),
        n(32, 75, 2), n(34, 79, 2), n(36, 82, 2), n(38, 80, 2),
        n(40, 79, 2), n(42, 80, 2), n(44, 82, 2), n(46, 84, 2),
        n(48, 82, 2), n(50, 79, 2), n(52, 75, 2), n(54, 79, 2),
        n(56, 72, 4), n(60, 75, 2), n(62, 72, 2),
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Sunflower Spin — "Sunflower Carousel Waltz" (150 bpm, 3/4, 8 bars)
// ---------------------------------------------------------------------------
const SUNFLOWER_BASS_ROOTS = [43, 40, 36, 38, 43, 40, 36, 38]; // G, Em, C, D …
const SUNFLOWER_CHORDS: readonly (readonly number[])[] = [
  [67, 71, 74], // G
  [64, 67, 71], // Em
  [60, 64, 67], // C
  [62, 66, 69], // D
  [67, 71, 74],
  [64, 67, 71],
  [60, 64, 67],
  [62, 66, 69],
];

const sunflowerSong: SongDef = {
  id: 'sunflower-spin',
  title: 'Sunflower Carousel Waltz',
  bpm: 150,
  beatsPerBar: 3,
  stepsPerBeat: 2,
  bars: 8,
  tracks: [
    {
      name: 'bell',
      wave: 'sine',
      gain: 0.48,
      decay: 0.42,
      notes: [
        n(0, 74, 2), n(2, 78, 1), n(3, 79, 1), n(4, 78, 2),
        n(6, 76, 2), n(8, 74, 1), n(9, 72, 1), n(10, 71, 2),
        n(12, 69, 2), n(14, 71, 1), n(15, 72, 1), n(16, 74, 2),
        n(18, 71, 2), n(20, 67, 2), n(22, 71, 2),
        n(24, 74, 2), n(26, 78, 1), n(27, 79, 1), n(28, 81, 2),
        n(30, 79, 2), n(32, 78, 1), n(33, 76, 1), n(34, 74, 2),
        n(36, 72, 2), n(38, 74, 1), n(39, 76, 1), n(40, 78, 2),
        n(42, 71, 2), n(44, 67, 1), n(45, 71, 1), n(46, 74, 2),
      ],
    },
    {
      name: 'oom',
      wave: 'triangle',
      gain: 0.4,
      notes: flat(
        SUNFLOWER_BASS_ROOTS.map((root, bar) => [
          n(bar * 6, root, 2),
          n(bar * 6 + 4, root + 7, 1),
        ]),
      ),
    },
    {
      name: 'pah',
      wave: 'triangle',
      gain: 0.2,
      notes: flat(
        SUNFLOWER_CHORDS.map((chord, bar) => [
          ...chord.map((m) => n(bar * 6 + 2, m, 1, 0.55)),
          ...chord.map((m) => n(bar * 6 + 4, m, 1, 0.45)),
        ]),
      ),
    },
    {
      name: 'carousel',
      wave: 'drum',
      gain: 0.3,
      notes: flat(
        Array.from({ length: 8 }, (_, bar) =>
          barHits(bar * 6, [
            [0, 36, 0.5],
            [2, 42, 0.24],
            [4, 42, 0.24],
          ]),
        ),
      ),
    },
  ],
};

// ---------------------------------------------------------------------------
// Results loop — "Paper Crown" (100 bpm, 4/4, 4 bars)
// ---------------------------------------------------------------------------
const resultsSong: SongDef = {
  id: 'results',
  title: 'Paper Crown',
  bpm: 100,
  beatsPerBar: 4,
  stepsPerBeat: 2,
  bars: 4,
  tracks: [
    {
      name: 'melody',
      wave: 'triangle',
      gain: 0.42,
      decay: 0.5,
      notes: [
        n(0, 72, 2), n(2, 69, 2), n(4, 65, 2), n(6, 69, 2),
        n(8, 74, 2), n(10, 72, 2), n(12, 69, 2), n(14, 67, 2),
        n(16, 69, 2), n(18, 72, 2), n(20, 77, 2), n(22, 76, 2),
        n(24, 74, 2), n(26, 72, 2), n(28, 69, 4),
      ],
    },
    {
      name: 'pad',
      wave: 'sine',
      gain: 0.16,
      decay: 1.1,
      notes: [
        n(0, 53, 7), n(0, 57, 7), n(0, 60, 7),
        n(8, 48, 7), n(8, 52, 7), n(8, 55, 7),
        n(16, 50, 7), n(16, 53, 7), n(16, 57, 7),
        n(24, 46, 7), n(24, 50, 7), n(24, 53, 7),
      ],
    },
    {
      name: 'bass',
      wave: 'triangle',
      gain: 0.35,
      notes: [
        n(0, 41, 3), n(4, 41, 3),
        n(8, 36, 3), n(12, 36, 3),
        n(16, 38, 3), n(20, 38, 3),
        n(24, 46, 3), n(28, 46, 3),
      ],
    },
    {
      name: 'sparkle',
      wave: 'drum',
      gain: 0.24,
      notes: [
        ...barHits(0, [[0, 36, 0.45]]),
        ...barHits(8, [[0, 36, 0.45]]),
        ...barHits(16, [[0, 36, 0.45]]),
        ...barHits(24, [[0, 36, 0.45]]),
        ...Array.from({ length: 16 }, (_, i) => n(i * 2 + 1, 42, 1, 0.2)),
      ],
    },
  ],
};

/** All songs keyed by id; every sound loop in the game lives here as data. */
export const SONGS: Record<string, SongDef> = {
  title: titleSong,
  'pantry-press': pantrySong,
  'counter-push': counterSong,
  'sunflower-spin': sunflowerSong,
  results: resultsSong,
};

export const SONG_IDS = Object.keys(SONGS);
