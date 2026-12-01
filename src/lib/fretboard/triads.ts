// Triads on sets of three neighbouring strings: every closed shape up the neck, named by
// its inversion (which chord tone is in the bass).

import { closedVoicings } from "./practice";
import { CHORDS, chordIndex, type FretNote } from "./theory";

const mod = (n: number, m: number) => ((n % m) + m) % m;

export const TRIAD_TYPES: { name: string; symbol: string; chord: number }[] = [
  { name: "Major", symbol: "" },
  { name: "Minor", symbol: "m" },
  { name: "Diminished", symbol: "dim" },
  { name: "Augmented", symbol: "aug" },
  { name: "Sus2", symbol: "sus2" },
  { name: "Sus4", symbol: "sus4" },
].map((t) => ({ ...t, chord: chordIndex(t.symbol) }));

/** Every set of three neighbouring strings, lowest first, named by string number (the highest string is 1). */
export function stringSets(tuning: number[]): { name: string; strings: number[] }[] {
  const n = tuning.length;
  return Array.from({ length: Math.max(0, n - 2) }, (_, s) => ({
    name: `Strings ${n - s}-${n - s - 1}-${n - s - 2}`,
    strings: [s, s + 1, s + 2],
  }));
}

export const INVERSION_NAMES = ["Root position", "1st inversion", "2nd inversion"];

export interface TriadShape {
  /** [string, fret], lowest string first. */
  notes: FretNote[];
  /** 0 root position, 1 first inversion, 2 second inversion. */
  inversion: number;
  inversionName: string;
  /** Each note's role, lowest string first: R, 3, 5 (or b3, b5, #5, 2, 4). */
  order: string[];
  lowFret: number;
}

const role = (label: string) => (label === "1" ? "R" : label);

/** Every closed shape of a triad on one string set, up the neck. */
export function triadShapes(tuning: number[], strings: number[], root: number, chordIdx: number): TriadShape[] {
  const tones = CHORDS[chordIdx].tones;
  const labelOf = (midi: number) => tones.find((t) => mod(root + t.semis, 12) === mod(midi, 12))?.label ?? "?";
  return closedVoicings(tuning, strings, root, tones)
    .map((notes) => {
      const order = notes.map(([s, f]) => role(labelOf(tuning[s] + f)));
      const bass = labelOf(tuning[notes[0][0]] + notes[0][1]);
      const inversion = Math.max(0, tones.findIndex((t) => t.label === bass));
      return { notes, inversion, inversionName: INVERSION_NAMES[inversion], order, lowFret: Math.min(...notes.map((n) => n[1])) };
    })
    .sort((a, b) => a.lowFret - b.lowFret || a.notes.reduce((s, n) => s + n[1], 0) - b.notes.reduce((s, n) => s + n[1], 0));
}
