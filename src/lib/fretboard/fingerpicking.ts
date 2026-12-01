// Fingerpicking patterns: which finger plays which string on each step of the bar, with
// the thumb (p) on the bass and index, middle and ring (i, m, a) on the treble strings.

import { NUM_FRETS, type Voicing } from "./theory";

/** p: thumb on the root in the bass; p2: thumb on the alternate bass note; i, m, a: index, middle, ring. */
export type Finger = "p" | "p2" | "i" | "m" | "a";

export interface PickPattern {
  id: string;
  name: string;
  meter: "4/4" | "3/4" | "6/8";
  /** Steps in one bar. */
  slots: number;
  /** Steps in one beat (the beat a tempo counts). */
  perBeat: number;
  /** What each step plays: no fingers is a rest, two or more is a pinch. */
  steps: Finger[][];
  about: string;
  songs: string[];
}

export const PICK_PATTERNS: PickPattern[] = [
  {
    id: "pima", name: "Thumb, then each finger (p-i-m-a)", meter: "4/4", slots: 8, perBeat: 2,
    steps: [["p"], ["i"], ["m"], ["a"], ["p2"], ["i"], ["m"], ["a"]],
    about: "The first pattern most players learn: the thumb plays the bass, then index, middle and ring climb the top three strings. The second half starts on the alternate bass note.",
    songs: [],
  },
  {
    id: "pimami", name: "Up and back (p-i-m-a-m-i)", meter: "6/8", slots: 6, perBeat: 3,
    steps: [["p"], ["i"], ["m"], ["a"], ["m"], ["i"]],
    about: "Up the strings and back down in one rolling bar of six. Count it in two big beats (1-2-3, 4-5-6). It gives a song a slow, swaying feel.",
    songs: ["House of the Rising Sun (The Animals)"],
  },
  {
    id: "pimi", name: "p-i-m-i", meter: "4/4", slots: 8, perBeat: 2,
    steps: [["p"], ["i"], ["m"], ["i"], ["p2"], ["i"], ["m"], ["i"]],
    about: "Only two fingers on the treble, rocking between the G and B strings. Easy to keep even, and a good first step towards Travis picking.",
    songs: [],
  },
  {
    id: "pami", name: "Backward roll (p-a-m-i)", meter: "4/4", slots: 8, perBeat: 2,
    steps: [["p"], ["a"], ["m"], ["i"], ["p2"], ["a"], ["m"], ["i"]],
    about: "The p-i-m-a pattern turned around: after the bass, the fingers fall from the top string down. Practise it after p-i-m-a so both directions feel the same.",
    songs: [],
  },
  {
    id: "pinch", name: "Pinch and roll", meter: "4/4", slots: 8, perBeat: 2,
    steps: [["p", "a"], ["i"], ["m"], ["i"], ["p2", "a"], ["i"], ["m"], ["i"]],
    about: "Thumb and ring finger pluck together (a pinch) on beats 1 and 3, so the melody note on top lands with the bass. Then the fingers fill in between.",
    songs: [],
  },
  {
    id: "travis", name: "Travis picking", meter: "4/4", slots: 8, perBeat: 2,
    steps: [["p", "m"], [], ["p2"], ["i"], ["p"], ["m"], ["p2"], ["i"]],
    about: "The thumb keeps a steady bass on every beat, alternating root and alternate bass, while the fingers play between the beats. Get the thumb going on its own first, then add the fingers one at a time.",
    songs: ["Dust in the Wind (Kansas)", "Landslide (Fleetwood Mac)"],
  },
  {
    id: "waltz", name: "Waltz: bass, chord, chord", meter: "3/4", slots: 6, perBeat: 2,
    steps: [["p"], [], ["i", "m", "a"], [], ["i", "m", "a"], []],
    about: "Three beats to the bar: the thumb plays the bass on 1, and the three fingers pluck the chord together on 2 and 3 (boom-chick-chick).",
    songs: [],
  },
];

export interface FingerSpot {
  string: number;
  fret: number;
}

/** Where each finger plays on a chord shape. */
export function fingerSpots(v: Voicing, tuning: number[]): Record<Finger, FingerSpot> {
  const sounded = v.frets.map((f, s) => (f === null ? -1 : s)).filter((s) => s >= 0);
  const p = v.bassString;
  const at = (s: number): FingerSpot => ({ string: s, fret: v.frets[s] ?? 0 });
  const trebles = sounded.filter((s) => s > p);
  const top = trebles.slice(-3);
  const a = top[top.length - 1] ?? p;
  const m = top[top.length - 2] ?? a;
  const i = top[top.length - 3] ?? m;
  // The alternate bass: a chord note two strings (or one) above the root, below the fingers' strings.
  const alt = [p + 2, p + 1].find((s) => sounded.includes(s) && s < i);
  let p2: FingerSpot = at(p);
  if (alt !== undefined) p2 = at(alt);
  else if (p > 0) {
    // Otherwise the string below the root, on a chord note near the shape (D chord: the open A).
    const pcs = new Set(sounded.map((s) => (tuning[s] + (v.frets[s] ?? 0)) % 12));
    const fretted = sounded.map((s) => v.frets[s] ?? 0);
    const near = Math.min(...fretted);
    let best: number | null = null;
    for (let f = 0; f <= NUM_FRETS; f++) {
      if (pcs.has((tuning[p - 1] + f) % 12) && (best === null || Math.abs(f - near) < Math.abs(best - near))) best = f;
    }
    if (best !== null) p2 = { string: p - 1, fret: best };
  }
  return { p: at(p), p2, i: at(i), m: at(m), a: at(a) };
}

/** Which string each finger plays on a chord shape. */
export function fingerStrings(v: Voicing, tuning: number[]): Record<Finger, number> {
  const s = fingerSpots(v, tuning);
  return { p: s.p.string, p2: s.p2.string, i: s.i.string, m: s.m.string, a: s.a.string };
}

export interface PickNote {
  slot: number;
  finger: Finger;
  string: number;
  fret: number;
}

/** The notes one bar of a pattern plays on a chord shape. */
export function patternNotes(p: PickPattern, v: Voicing, tuning: number[]): PickNote[] {
  const spots = fingerSpots(v, tuning);
  return p.steps.flatMap((fingers, slot) => fingers.map((finger) => ({ slot, finger, ...spots[finger] })));
}

/** A pattern written out: "p+m – p i p m p i" (the alternate bass is played by the thumb too). */
export function patternText(p: PickPattern): string {
  return p.steps.map((fs) => (fs.length ? fs.map((f) => (f === "p2" ? "p" : f)).join("+") : "–")).join(" ");
}

/** How a bar of the pattern is counted: "1 & 2 & 3 & 4 &", or 1–6 in 6/8. */
export function countText(p: PickPattern): string[] {
  if (p.meter === "6/8") return Array.from({ length: p.slots }, (_, k) => String(k + 1));
  return Array.from({ length: p.slots }, (_, k) => (k % p.perBeat === 0 ? String(k / p.perBeat + 1) : p.perBeat === 2 ? "&" : ["e", "&", "a"][(k % p.perBeat) - 1] ?? "·"));
}
