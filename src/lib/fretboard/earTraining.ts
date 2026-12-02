// Ear training beyond intervals: telling scales and modes apart, telling chord
// progressions apart, and playing a short melody back by ear. Pure logic; the
// questions, the notes that play them and the checking of an answer.

import { CHORDS, PROGRESSIONS, chordIndex, findScale, plainName } from "./theory";

const mod = (n: number, m: number) => ((n % m) + m) % m;
type Rand = () => number;

/** A note to play `at` seconds from now. */
export interface TimedNote {
  midi: number;
  at: number;
}

const pick = <T,>(items: T[], rand: Rand): T => items[Math.min(items.length - 1, Math.floor(rand() * items.length))];

// ── Scales and modes ──────────────────────────────────────────────────────────

export const SCALE_POOL = [
  "Major (Ionian)", "Natural Minor (Aeolian)", "Dorian", "Mixolydian", "Lydian", "Phrygian", "Locrian",
  "Harmonic Minor", "Melodic Minor", "Major Pentatonic", "Minor Pentatonic", "Blues",
];

/** The four easiest to tell apart: two modes of major and two of minor. */
export const SCALE_STARTER = ["Major (Ionian)", "Natural Minor (Aeolian)", "Dorian", "Mixolydian"];

/** What to listen for in each scale. */
export const SCALE_CLUES: Record<string, string> = {
  "Major (Ionian)": "Bright and settled: the do-re-mi scale. The 7th leads straight up to the top note.",
  "Natural Minor (Aeolian)": "Dark and sad: a flat 3rd, 6th and 7th. The 7th sits a whole step under the top note.",
  "Dorian": "Minor, but lifted: it has the flat 3rd and 7th of minor with a bright natural 6th. Think Scarborough Fair.",
  "Mixolydian": "Major, but relaxed and bluesy: a bright major 3rd with a flat 7th, like the Game of Thrones or Sweet Home Alabama sound.",
  "Lydian": "Dreamy and floating: major with a raised 4th that sounds like it wants to go up. Think The Simpsons theme.",
  "Phrygian": "Dark and Spanish: a flat 2nd right above the root, a tense half step. Think flamenco or metal.",
  "Locrian": "Unstable and eerie: a flat 2nd and a flat 5th, so the root has no steady 5th above it.",
  "Harmonic Minor": "Minor with an exotic gap: a flat 6th and a natural 7th leave a step and a half just under the top note.",
  "Melodic Minor": "Minor on the way up: a flat 3rd, but natural 6th and 7th, so it ends bright.",
  "Major Pentatonic": "Five notes, open and sweet: major without the 4th and 7th, so nothing clashes.",
  "Minor Pentatonic": "Five notes, the rock and blues sound: minor without the 2nd and 6th.",
  "Blues": "Minor pentatonic plus the flat 5th, the bluesy note that sits between the 4th and 5th.",
};

export interface ScaleQuestion {
  scale: string;
  /** The note the scale starts on. */
  rootMidi: number;
}

/** A scale from the pool (never the one just asked) from a random root. */
export function makeScaleQuestion(pool: string[], rand: Rand = Math.random, prev?: ScaleQuestion): ScaleQuestion {
  const choices = pool.length > 1 ? pool.filter((n) => n !== prev?.scale) : pool;
  const scale = pick(choices, rand);
  return { scale, rootMidi: 48 + Math.min(11, Math.floor(rand() * 12)) };
}

const SCALE_STEP = 0.42;

/** The scale played up from its root to its octave. */
export function scaleNotes(q: ScaleQuestion): TimedNote[] {
  const up = [...findScale(q.scale).tones.map((t) => t.semis), 12];
  return up.map((semis, i) => ({ midi: q.rootMidi + semis, at: i * SCALE_STEP }));
}

/** Seconds a scale takes to play. */
export const scaleLength = (q: ScaleQuestion) => scaleNotes(q).length * SCALE_STEP + 0.8;

// ── Chord progressions ───────────────────────────────────────────────────────

/** Four-chord progressions, all easy to tell apart by what the chords do. */
export const PROGRESSION_POOL = [
  "I – IV – V – I", "I – V – vi – IV (pop)", "vi – IV – I – V", "I – vi – IV – V (doo-wop)",
  "Minor i – iv – v", "Minor i – bVII – bVI – bVII", "Andalusian i – bVII – bVI – V", "Mixolydian I – bVII – IV – I",
  "ii – V – I (jazz)", "I – vi – ii – V (turnaround)",
];

export const PROGRESSION_STARTER = PROGRESSION_POOL.slice(0, 4);

export interface ProgressionQuestion {
  name: string;
  /** Pitch class of the key (0 = C). */
  keyPc: number;
}

export function makeProgressionQuestion(pool: string[], rand: Rand = Math.random, prev?: ProgressionQuestion): ProgressionQuestion {
  const choices = pool.length > 1 ? pool.filter((n) => n !== prev?.name) : pool;
  return { name: pick(choices, rand), keyPc: Math.min(11, Math.floor(rand() * 12)) };
}

function chordsOf(q: ProgressionQuestion) {
  const preset = PROGRESSIONS.find((p) => p.name === q.name);
  if (!preset) throw new Error(`Unknown progression "${q.name}"`);
  return preset.chords.map(([semis, symbol]) => ({ rootPc: mod(q.keyPc + semis, 12), def: CHORDS[chordIndex(symbol)] }));
}

/** Each chord's notes: its root an octave down as a bass note, then the chord from the root. */
export function progressionChordMidis(q: ProgressionQuestion): number[][] {
  return chordsOf(q).map(({ rootPc, def }) => {
    const root = 48 + rootPc;
    return [root - 12, ...def.tones.map((t) => root + t.semis)];
  });
}

/** "C", "F", "G", "C" — the chords in the key. */
export function progressionChordNames(q: ProgressionQuestion): string[] {
  return chordsOf(q).map(({ rootPc, def }) => `${plainName(rootPc)}${def.symbol}`);
}

const CHORD_STEP = 1.3;

export function progressionNotes(q: ProgressionQuestion): TimedNote[] {
  return progressionChordMidis(q).flatMap((midis, i) => midis.map((midi, j) => ({ midi, at: i * CHORD_STEP + j * 0.03 })));
}

export const progressionLength = (q: ProgressionQuestion) => progressionChordMidis(q).length * CHORD_STEP + 1;

// ── Melodies ─────────────────────────────────────────────────────────────────

export interface MelodyQuestion {
  scale: string;
  rootMidi: number;
  midis: number[];
}

/**
 * A short melody in a scale: it starts on the key note and moves a step or a skip at a
 * time, up to the octave, never repeating a note.
 */
export function makeMelodyQuestion(scale: string, length: number, rand: Rand = Math.random): MelodyQuestion {
  const semis = findScale(scale).tones.map((t) => t.semis);
  const ladder = [...semis, 12];
  const rootMidi = 52 + Math.min(11, Math.floor(rand() * 12));
  let idx = 0;
  const midis = [rootMidi];
  while (midis.length < length) {
    const options = [-2, -1, 1, 2].filter((s) => idx + s >= 0 && idx + s < ladder.length);
    idx += pick(options, rand);
    midis.push(rootMidi + ladder[idx]);
  }
  return { scale, rootMidi, midis };
}

const MELODY_STEP = 0.6;
const MELODY_START = 1.4;

/** The key note, a pause, then the melody. */
export function melodyNotes(q: MelodyQuestion): TimedNote[] {
  return [{ midi: q.rootMidi, at: 0 }, ...q.midis.map((midi, i) => ({ midi, at: MELODY_START + i * MELODY_STEP }))];
}

export const melodyLength = (q: MelodyQuestion) => MELODY_START + q.midis.length * MELODY_STEP + 0.8;

/** What you played back, note by note: the same pitch, not just the same note name an octave away. */
export function checkMelody(q: MelodyQuestion, picked: number[]): { right: boolean[]; correct: number } {
  const right = q.midis.map((m, i) => picked[i] === m);
  return { right, correct: right.filter(Boolean).length };
}

/** A melody played back as you picked it. */
export function playedBack(picked: number[]): TimedNote[] {
  return picked.map((midi, i) => ({ midi, at: i * MELODY_STEP }));
}
