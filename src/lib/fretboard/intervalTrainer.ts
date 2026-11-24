// The interval trainer: each interval with a well-known tune that opens with it (going
// up, and going down where a famous one exists), every place it can be played, and the
// questions the quiz asks.

import { NUM_FRETS } from "./theory";

/** How the two notes are played: one after the other going up or down, or together. */
export type Direction = "up" | "down" | "together";
/** What the quiz asks: one direction, or a mix of all three. */
export type DirectionChoice = Direction | "mixed";

export interface SongExample {
  song: string;
  /** Which two notes of the tune make the interval. */
  where: string;
}

export interface IntervalInfo {
  semis: number;
  name: string;
  short: string;
  sound: string;
  up: SongExample;
  down: SongExample | null;
}

export const INTERVAL_INFO: IntervalInfo[] = [
  {
    semis: 1, name: "Minor 2nd", short: "m2", sound: "Tight and tense: the sound of suspense.",
    up: { song: "Jaws theme (John Williams)", where: "the two-note shark motif" },
    down: { song: "Für Elise (Beethoven)", where: "the first two notes" },
  },
  {
    semis: 2, name: "Major 2nd", short: "M2", sound: "One step: the next note of a scale.",
    up: { song: "Happy Birthday", where: "the 2nd and 3rd notes" },
    down: { song: "Mary Had a Little Lamb", where: "the first two notes" },
  },
  {
    semis: 3, name: "Minor 3rd", short: "m3", sound: "Dark or sad: the bottom of a minor chord.",
    up: { song: "Smoke on the Water (Deep Purple)", where: "the riff's first two notes" },
    down: { song: "Hey Jude (The Beatles)", where: "the first two notes" },
  },
  {
    semis: 4, name: "Major 3rd", short: "M3", sound: "Bright and happy: the bottom of a major chord.",
    up: { song: "When the Saints Go Marching In", where: "the first two notes" },
    down: { song: "Swing Low, Sweet Chariot", where: "the first two notes" },
  },
  {
    semis: 5, name: "Perfect 4th", short: "P4", sound: "Open and strong, like a call to attention.",
    up: { song: "Here Comes the Bride (Wagner)", where: "the first two notes" },
    down: { song: "Eine kleine Nachtmusik (Mozart)", where: "the first two notes" },
  },
  {
    semis: 6, name: "Tritone", short: "TT", sound: "Restless and unstable: three whole steps that want to move.",
    up: { song: "The Simpsons theme", where: "the first two notes" },
    down: { song: "Black Sabbath (Black Sabbath)", where: "the riff's high note falling to the last one" },
  },
  {
    semis: 7, name: "Perfect 5th", short: "P5", sound: "Hollow and powerful: the power chord.",
    up: { song: "Star Wars main theme (John Williams)", where: "the first two notes" },
    down: { song: "The Flintstones theme", where: "the first two notes" },
  },
  {
    semis: 8, name: "Minor 6th", short: "m6", sound: "Bittersweet and yearning.",
    up: { song: "The Entertainer (Scott Joplin)", where: "the leap up after the first three notes" },
    down: null,
  },
  {
    semis: 9, name: "Major 6th", short: "M6", sound: "Warm and sweet.",
    up: { song: "My Bonnie Lies Over the Ocean", where: "the first two notes" },
    down: { song: "Nobody Knows the Trouble I've Seen", where: "the first two notes" },
  },
  {
    semis: 10, name: "Minor 7th", short: "m7", sound: "Bluesy and unfinished: the 7 of a dominant 7th chord.",
    up: { song: "Star Trek theme (original series)", where: "the first two notes" },
    down: null,
  },
  {
    semis: 11, name: "Major 7th", short: "M7", sound: "Dreamy and tense: a half step short of the octave.",
    up: { song: "Take On Me (a-ha)", where: "the leap in the chorus" },
    down: null,
  },
  {
    semis: 12, name: "Octave", short: "8ve", sound: "The same note, higher.",
    up: { song: "Somewhere Over the Rainbow", where: "the first two notes" },
    down: null,
  },
];

export const intervalInfo = (semis: number): IntervalInfo => INTERVAL_INFO[semis - 1];

export interface Spot {
  string: number;
  fret: number;
  midi: number;
}

export interface IntervalShape {
  root: Spot;
  other: Spot;
  /** The shape in words, the same wherever it's played: "next string, 2 frets higher". */
  shape: string;
}

const frets = (n: number) => `${n} fret${n === 1 ? "" : "s"}`;

function describe(strings: number, df: number): string {
  const across = strings === 0 ? "same string" : strings === 1 ? "next string" : `${strings} strings over`;
  const along = df === 0 ? "same fret" : df > 0 ? `${frets(df)} higher` : `${frets(-df)} lower`;
  return `${across}, ${along}`;
}

/**
 * Every place an interval can be played from a root (pitch class) with one hand: the root
 * anywhere up to the 12th fret, the other note on the same or a higher string at most
 * four frets away. Lowest string first, then up the neck.
 */
export function intervalShapes(tuning: number[], rootPc: number, semis: number): IntervalShape[] {
  const out: IntervalShape[] = [];
  tuning.forEach((open, s1) => {
    for (let f1 = 0; f1 <= 12; f1++) {
      const midi = open + f1;
      if (((midi % 12) + 12) % 12 !== ((rootPc % 12) + 12) % 12) continue;
      for (let s2 = s1; s2 < tuning.length; s2++) {
        const f2 = midi + semis - tuning[s2];
        if (f2 < 0 || f2 > NUM_FRETS || Math.abs(f2 - f1) > 4) continue;
        out.push({ root: { string: s1, fret: f1, midi }, other: { string: s2, fret: f2, midi: midi + semis }, shape: describe(s2 - s1, f2 - f1) });
      }
    }
  });
  return out;
}

/** The shape to hear first: from the lowest string near the 5th fret, across two strings if it can be. */
export function demoShape(shapes: IntervalShape[]): IntervalShape | null {
  if (shapes.length === 0) return null;
  const cost = (p: IntervalShape) => (p.root.string === 0 ? 0 : 100) + (p.other.string > p.root.string ? 0 : 50) + Math.abs(p.root.fret - 5);
  return [...shapes].sort((a, b) => cost(a) - cost(b))[0];
}

/** The quiz's starter set: the intervals that are easiest to tell apart. */
export const STARTER_SET = [2, 4, 5, 7, 12];

/**
 * The tune to remember an interval by. Played together there's no tune, so the upward
 * one is the reminder; going down without a famous downward tune there is none.
 */
export function exampleFor(semis: number, direction: Direction): SongExample | null {
  const info = intervalInfo(semis);
  return direction === "down" ? info.down : info.up;
}

export interface IntervalQuestion {
  semis: number;
  direction: Direction;
  /** The note played first (MIDI). */
  first: number;
  second: number;
}

const DIRECTIONS: Direction[] = ["up", "down", "together"];

/**
 * A random interval from `pool` (half steps) in the asked direction, with its low note
 * somewhere from A2 to A3. It is never the same interval as `prev` when the pool has another.
 */
export function makeIntervalQuestion(pool: number[], choice: DirectionChoice, rand: () => number = Math.random, prev?: IntervalQuestion): IntervalQuestion {
  if (pool.length === 0) throw new Error("Pick at least one interval to practise.");
  const options = prev && pool.length > 1 ? pool.filter((s) => s !== prev.semis) : pool;
  const pick = <T,>(list: T[]) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const semis = pick(options);
  const direction = choice === "mixed" ? pick(DIRECTIONS) : choice;
  const low = 45 + Math.floor(rand() * 13);
  return direction === "down" ? { semis, direction, first: low + semis, second: low } : { semis, direction, first: low, second: low + semis };
}

/** When each note sounds, in seconds from now. */
export function intervalNotes(q: Pick<IntervalQuestion, "first" | "second" | "direction">): { midi: number; at: number }[] {
  const gap = q.direction === "together" ? 0 : 0.8;
  return [{ midi: q.first, at: 0 }, { midi: q.second, at: gap }];
}

/** How long an interval takes to play, to show it as playing until then. */
export const playLength = (direction: Direction) => (direction === "together" ? 1.4 : 2.0);
