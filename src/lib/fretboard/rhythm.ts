// Rhythm: note values with the words that help you feel them ("Co-co-nut" for a
// triplet), the levels they're learned in, rhythms built from them, how close a tapped
// rhythm was, subdivision drills and strumming patterns.

import { readLocalStorageJSON, writeLocalStorageJSON } from "../../hooks/useLocalStorageJSON";

export interface RhythmFigure {
  id: string;
  name: string;
  /** How many beats (quarter notes) it fills. */
  beats: number;
  /** Each note's length in beats; a negative length is a rest. */
  durations: number[];
  /** The word said with it, one syllable per note ("" for a rest). */
  words: string[];
  /** The word as it's written on the card: "Co-co-nut". */
  word: string;
  /** How each note is counted: 1, e, &, a / 1, trip, let. */
  count: string[];
  level: number;
  about: string;
  /** A tuplet bracket over the notes (3 for triplets, 5 for quintuplets). */
  tuplet?: number;
  /** Written as two eighths, played long-short. */
  swing?: boolean;
}

const T3 = 1 / 3;

export const FIGURES: RhythmFigure[] = [
  {
    id: "quarter", name: "Quarter note", beats: 1, durations: [1], words: ["Tea"], word: "Tea", count: ["1"], level: 1,
    about: "One note on the beat: the pulse itself. Say \"tea\" on every click.",
  },
  {
    id: "eighths", name: "Two eighth notes", beats: 1, durations: [0.5, 0.5], words: ["Cof", "fee"], word: "Cof-fee", count: ["1", "&"], level: 1,
    about: "The beat split in two: \"cof\" on the beat, \"fee\" halfway to the next. Count it 1 & 2 &.",
  },
  {
    id: "half", name: "Half note", beats: 2, durations: [2], words: ["Pie"], word: "Pie-e", count: ["1"], level: 1,
    about: "One note held for two beats. Say \"pie\" and stretch it through the second click.",
  },
  {
    id: "quarterRest", name: "Quarter rest", beats: 1, durations: [-1], words: [""], word: "(shh)", count: ["(1)"], level: 2,
    about: "A beat of silence. Keep counting it in your head (or whisper \"shh\"): rests are part of the rhythm, not a pause in it.",
  },
  {
    id: "whole", name: "Whole note", beats: 4, durations: [4], words: ["Cake"], word: "Ca-a-a-ake", count: ["1"], level: 2,
    about: "One note held for a whole bar of four beats.",
  },
  {
    id: "offbeat", name: "Eighth rest, eighth note", beats: 1, durations: [-0.5, 0.5], words: ["", "pop"], word: "(shh)-pop", count: ["(1)", "&"], level: 2,
    about: "Silent on the beat, a note on the \"&\". The first step towards syncopation: feel the beat you don't play.",
  },
  {
    id: "sixteenths", name: "Four sixteenth notes", beats: 1, durations: [0.25, 0.25, 0.25, 0.25], words: ["Wa", "ter", "mel", "on"], word: "Wa-ter-mel-on", count: ["1", "e", "&", "a"], level: 3,
    about: "The beat split in four, evenly. Count it 1 e & a; \"wa\" lands on the beat.",
  },
  {
    id: "longShortShort", name: "Eighth + two sixteenths", beats: 1, durations: [0.5, 0.25, 0.25], words: ["Straw", "ber", "ry"], word: "Straw-ber-ry", count: ["1", "&", "a"], level: 4,
    about: "Long-short-short: the gallop. Watermelon with the \"ter\" left out.",
  },
  {
    id: "shortShortLong", name: "Two sixteenths + eighth", beats: 1, durations: [0.25, 0.25, 0.5], words: ["Mac", "and", "cheese"], word: "Mac-and-cheese", count: ["1", "e", "&"], level: 4,
    about: "Short-short-long: the gallop turned around. Watermelon with the \"on\" left out.",
  },
  {
    id: "dotted", name: "Dotted eighth + sixteenth", beats: 1, durations: [0.75, 0.25], words: ["Hump", "ty"], word: "Hump-ty", count: ["1", "a"], level: 5,
    about: "A long note and a quick one just before the next beat, like \"Hump-ty Dump-ty\". The short note is the last sixteenth (the \"a\").",
  },
  {
    id: "papaya", name: "Sixteenth–eighth–sixteenth", beats: 1, durations: [0.25, 0.5, 0.25], words: ["Pa", "pa", "ya"], word: "Pa-pa-ya", count: ["1", "e", "a"], level: 5,
    about: "Short-long-short inside one beat: the middle note pushes against the \"&\". A small syncopation that funk and Latin music lean on.",
  },
  {
    id: "syncopation", name: "Syncopation: eighth–quarter–eighth", beats: 2, durations: [0.5, 1, 0.5], words: ["Ba", "na", "na"], word: "Ba-na-na", count: ["1", "&", "&"], level: 5,
    about: "The note on the \"&\" of 1 is held through beat 2, so beat 2 has no new note: the accent falls between the clicks. The most common syncopation in pop.",
  },
  {
    id: "triplet", name: "Eighth-note triplet", beats: 1, durations: [T3, T3, T3], words: ["Co", "co", "nut"], word: "Co-co-nut", count: ["1", "trip", "let"], level: 6, tuplet: 3,
    about: "The beat split in three, evenly. \"Co-co-nut\" (or \"pine-ap-ple\") fits it naturally. Feel the difference from \"cof-fee\" and \"wa-ter-mel-on\".",
  },
  {
    id: "swing", name: "Swing eighths", beats: 1, durations: [2 * T3, T3], words: ["Co", "nut"], word: "Co-(co)-nut", count: ["1", "let"], level: 6, swing: true,
    about: "A coconut with the middle syllable left out: long-short. Written as two eighths but played this way in blues, jazz and shuffles.",
  },
  {
    id: "quintuplet", name: "Quintuplet", beats: 1, durations: [0.2, 0.2, 0.2, 0.2, 0.2], words: ["Hip", "po", "pot", "a", "mus"], word: "Hip-po-pot-a-mus", count: ["1", "2", "3", "4", "5"], level: 7, tuplet: 5,
    about: "Five even notes in one beat. Saying \"hip-po-pot-a-mus\" in time is the easiest way to get it even.",
  },
];

export interface RhythmLevel {
  n: number;
  name: string;
  about: string;
  /** The figures this level adds. */
  figures: string[];
}

export const LEVELS: RhythmLevel[] = [
  { n: 1, name: "Steady beats", about: "Quarter notes, eighth notes and half notes: feel the pulse and split it in two.", figures: ["quarter", "eighths", "half"] },
  { n: 2, name: "Rests and long notes", about: "Silence that still counts, notes held for a whole bar, and a note on the \"&\".", figures: ["quarterRest", "whole", "offbeat"] },
  { n: 3, name: "Sixteenths", about: "The beat split in four.", figures: ["sixteenths"] },
  { n: 4, name: "Eighths and sixteenths together", about: "Gallops forwards and backwards.", figures: ["longShortShort", "shortShortLong"] },
  { n: 5, name: "Dots and syncopation", about: "Long-short dotted rhythms and notes that push against the beat.", figures: ["dotted", "papaya", "syncopation"] },
  { n: 6, name: "Triplets and swing", about: "The beat in three, and swing eighths.", figures: ["triplet", "swing"] },
  { n: 7, name: "Odd groupings", about: "Five notes to the beat.", figures: ["quintuplet"] },
];

export const figure = (id: string): RhythmFigure => {
  const f = FIGURES.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown rhythm figure "${id}"`);
  return f;
};

export interface Onset {
  /** Beats from the start. */
  time: number;
  /** Length in beats. */
  length: number;
  rest: boolean;
  word: string;
  count: string;
  /** Which figure it belongs to, and which note of it. */
  fig: number;
  note: number;
}

/** Every note and rest of a rhythm, in order, with when it starts. */
export function onsets(figs: RhythmFigure[]): Onset[] {
  const out: Onset[] = [];
  let t = 0;
  figs.forEach((f, fi) => {
    f.durations.forEach((d, k) => {
      out.push({ time: t, length: Math.abs(d), rest: d < 0, word: f.words[k], count: f.count[k], fig: fi, note: k });
      t += Math.abs(d);
    });
  });
  return out;
}

/**
 * A rhythm of `bars` bars from the figures up to `level`, about half of them from the
 * level's own new figures. No figure crosses a bar line, and every bar has a note in it.
 */
export function makeRhythm(level: number, bars: number, beatsPerBar = 4, rand: () => number = Math.random): RhythmFigure[] {
  const lv = Math.max(1, Math.min(LEVELS.length, level));
  const open = FIGURES.filter((f) => f.level <= lv);
  const fresh = FIGURES.filter((f) => f.level === lv);
  const pick = <T,>(list: T[]) => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
  const out: RhythmFigure[] = [];
  for (let b = 0; b < bars; b++) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const bar: RhythmFigure[] = [];
      let left = beatsPerBar;
      while (left > 1e-9) {
        const fits = (list: RhythmFigure[]) => list.filter((f) => f.beats <= left + 1e-9);
        const freshFit = fits(fresh);
        const f = freshFit.length && rand() < 0.5 ? pick(freshFit) : pick(fits(open));
        bar.push(f);
        left -= f.beats;
      }
      if (bar.some((f) => f.durations.some((d) => d > 0)) || attempt === 49) {
        out.push(...bar);
        break;
      }
    }
  }
  return out;
}

/** The same rhythm (same figures in the same order). */
export const sameRhythm = (a: RhythmFigure[], b: RhythmFigure[]) => a.length === b.length && a.every((f, i) => f.id === b[i].id);

export interface TapScore {
  hits: { expected: number; tap: number; offsetMs: number }[];
  /** Expected times nobody tapped near. */
  missed: number[];
  /** Taps that matched no note. */
  extra: number[];
  /** 0–100. */
  accuracy: number;
  /** Average of the hits' offsets: negative is early. */
  meanOffsetMs: number;
  verdict: "on time" | "rushing" | "dragging" | "missed";
}

/**
 * How close taps (seconds) came to the notes they were meant to hit. Each note takes the
 * nearest unused tap within `tolerance`; a hit within 30 ms counts in full, and less the
 * further off it is. Taps that hit nothing count against the score too.
 */
export function scoreTaps(expected: number[], taps: number[], tolerance = 0.15): TapScore {
  const used = new Set<number>();
  const hits: TapScore["hits"] = [];
  const missed: number[] = [];
  for (const e of expected) {
    let best = -1;
    taps.forEach((t, i) => {
      if (used.has(i) || Math.abs(t - e) > tolerance) return;
      if (best < 0 || Math.abs(t - e) < Math.abs(taps[best] - e)) best = i;
    });
    if (best < 0) missed.push(e);
    else {
      used.add(best);
      hits.push({ expected: e, tap: taps[best], offsetMs: (taps[best] - e) * 1000 });
    }
  }
  const extra = taps.filter((_, i) => !used.has(i));
  const credit = hits.reduce((s, h) => {
    const off = Math.abs(h.offsetMs) / 1000;
    return s + (off <= 0.03 ? 1 : Math.max(0.3, 1 - ((off - 0.03) / Math.max(0.001, tolerance - 0.03)) * 0.7));
  }, 0);
  const out = expected.length + extra.length;
  const accuracy = out === 0 ? 0 : Math.round((100 * credit) / out);
  const meanOffsetMs = hits.length ? hits.reduce((s, h) => s + h.offsetMs, 0) / hits.length : 0;
  const verdict: TapScore["verdict"] = hits.length === 0 ? "missed" : meanOffsetMs < -20 ? "rushing" : meanOffsetMs > 20 ? "dragging" : "on time";
  return { hits, missed, extra, accuracy, meanOffsetMs, verdict };
}

// ── Subdivisions ──────────────────────────────────────────────────────────────

export interface Subdivision {
  id: string;
  name: string;
  perBeat: number;
  word: string;
  count: string;
}

export const SUBDIVISIONS: Subdivision[] = [
  { id: "quarter", name: "Quarter notes", perBeat: 1, word: "Tea", count: "1 2 3 4" },
  { id: "eighths", name: "Eighth notes", perBeat: 2, word: "Cof-fee", count: "1 & 2 &" },
  { id: "triplets", name: "Triplets", perBeat: 3, word: "Co-co-nut", count: "1 trip let 2 trip let" },
  { id: "sixteenths", name: "Sixteenth notes", perBeat: 4, word: "Wa-ter-mel-on", count: "1 e & a 2 e & a" },
  { id: "quintuplets", name: "Quintuplets", perBeat: 5, word: "Hip-po-pot-a-mus", count: "1 2 3 4 5" },
];

export const SUBDIV_PLANS: { id: string; name: string; steps: string[] }[] = [
  { id: "updown", name: "Up and back down (1, 2, 3, 4 notes a beat)", steps: ["quarter", "eighths", "triplets", "sixteenths", "triplets", "eighths"] },
  { id: "five", name: "Up to five and back", steps: ["quarter", "eighths", "triplets", "sixteenths", "quintuplets", "sixteenths", "triplets", "eighths"] },
  { id: "twothree", name: "Twos against threes (eighths and triplets)", steps: ["eighths", "triplets"] },
  { id: "random", name: "Random (keeps you listening)", steps: [] },
];

/** A random order of subdivisions, never the same twice in a row. */
export function randomSubdivisions(count: number, rand: () => number = Math.random): string[] {
  const ids = SUBDIVISIONS.slice(0, 4).map((s) => s.id);
  const out: string[] = [];
  while (out.length < count) {
    const next = ids[Math.floor(rand() * ids.length) % ids.length];
    if (next !== out[out.length - 1]) out.push(next);
  }
  return out;
}

// ── Strumming ─────────────────────────────────────────────────────────────────

/** D down, U up; lower case is a ghost stroke (the hand moves but misses the strings); - is no stroke. */
export type Stroke = "D" | "U" | "d" | "u" | "-";

export interface StrumPattern {
  id: string;
  name: string;
  meter: "4/4" | "3/4";
  perBeat: number;
  strokes: Stroke[];
  swing?: boolean;
  /** The rhythm word that fits it, if one does. */
  word?: string;
  about: string;
}

const S = (s: string) => s.split("") as Stroke[];

export const STRUM_PATTERNS: StrumPattern[] = [
  { id: "downs", name: "All downs", meter: "4/4", perBeat: 1, strokes: S("DDDD"), word: "Tea tea tea tea", about: "One down-strum on every beat. Get the chord changes clean with this before anything else." },
  { id: "eighths", name: "Down-up eighths", meter: "4/4", perBeat: 2, strokes: S("DUDUDUDU"), word: "Cof-fee cof-fee", about: "Down on the beat, up on the \"&\". The hand never stops: down-up, down-up, like a pendulum." },
  { id: "faithful", name: "Old faithful", meter: "4/4", perBeat: 2, strokes: S("DuDUdUDU"), about: "Down, down-up, up-down-up: the most-used strum in pop and folk. The hand keeps moving on the missed strokes (shown faint), which is what keeps it even." },
  { id: "offbeat", name: "Offbeat (reggae and ska)", meter: "4/4", perBeat: 2, strokes: S("dUdUdUdU"), word: "(shh)-pop (shh)-pop", about: "Only the \"&\"s, short and crisp. The hand still moves down on each beat without hitting the strings." },
  { id: "gallop", name: "Gallop", meter: "4/4", perBeat: 4, strokes: S("DuDUDuDUDuDUDuDU"), word: "Straw-ber-ry", about: "Long-short-short on every beat in sixteenths: down, down-up. A driving rock and country feel." },
  { id: "shuffle", name: "Shuffle", meter: "4/4", perBeat: 2, strokes: S("DUDUDUDU"), swing: true, word: "Co-(co)-nut", about: "Down-up with a swing: each down is long and each up short, like a coconut with the middle left out." },
  { id: "push", name: "The push", meter: "4/4", perBeat: 2, strokes: S("DuDUdUdU"), word: "Ba-na-na", about: "A variation on old faithful that skips beat 4 too, so the chord change is pushed onto the \"&\" before the bar line." },
  { id: "waltz", name: "Waltz", meter: "3/4", perBeat: 2, strokes: S("DuDUDU"), about: "Three beats to the bar: a strong down on 1, then lighter down-ups on 2 and 3." },
];

/** How a strumming bar is counted: "1 & 2 & 3 & 4 &" or "1 e & a 2 e & a…". */
export function strumCount(p: StrumPattern): string[] {
  const names = p.perBeat === 4 ? ["", "e", "&", "a"] : p.perBeat === 2 ? ["", "&"] : [""];
  return p.strokes.map((_, k) => (k % p.perBeat === 0 ? String(k / p.perBeat + 1) : names[k % p.perBeat]));
}

/** When each stroke falls, in beats from the start of the bar (swung patterns play the "&" late). */
export function strokeTimes(p: StrumPattern): number[] {
  return p.strokes.map((_, k) => {
    const beat = Math.floor(k / p.perBeat);
    const sub = k % p.perBeat;
    if (p.swing && p.perBeat === 2) return beat + (sub === 1 ? 2 * T3 : 0);
    return beat + sub / p.perBeat;
  });
}

// ── Progress ──────────────────────────────────────────────────────────────────

const PROGRESS_KEY = "ph:fretboard:rhythm-progress";

export type RhythmProgress = Record<number, { best: number; tries: number }>;

export function loadRhythmProgress(): { progress: RhythmProgress; error: string | null } {
  const r = readLocalStorageJSON<RhythmProgress>(PROGRESS_KEY, {});
  return { progress: r.value && typeof r.value === "object" ? r.value : {}, error: r.error };
}

/** Save a tap-back score for a level. Throws if it cannot be saved. */
export function recordTapScore(progress: RhythmProgress, level: number, accuracy: number): RhythmProgress {
  const was = progress[level] ?? { best: 0, tries: 0 };
  const next = { ...progress, [level]: { best: Math.max(was.best, accuracy), tries: was.tries + 1 } };
  writeLocalStorageJSON(PROGRESS_KEY, next);
  return next;
}
