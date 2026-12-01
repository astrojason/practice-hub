import type { ReactNode } from "react";
import { onsets, type RhythmFigure } from "../../../lib/fretboard/rhythm";

const LINE_Y = 46;
const STEM_TOP = 14;
const EPS = 1e-6;

interface Props {
  figures: RhythmFigure[];
  beatsPerBar?: number;
  /** Draw a time signature and bar lines (off for a single figure on a card). */
  bars?: boolean;
  /** Show the words and the count under the notes. */
  words?: boolean;
  /** Index (into the rhythm's notes and rests) of the one sounding now. */
  now?: number | null;
  label?: string;
}

/** A rhythm written on one line: note heads, stems, beams, flags, dots, rests and tuplets. */
export function RhythmNotation({ figures, beatsPerBar = 4, bars = true, words = true, now = null, label }: Props) {
  const all = onsets(figures);
  // Wide enough per beat that the busiest figure's words don't run into each other.
  const busiest = Math.max(1, ...figures.map((f) => f.durations.length / f.beats));
  const BEAT_W = Math.max(64, busiest * 34);
  const total = figures.reduce((s, f) => s + f.beats, 0);
  const left = bars ? 34 : 6;
  const width = left + total * BEAT_W + 10;
  const height = words ? 104 : 64;
  const headX = (t: number) => left + t * BEAT_W + 14;
  const parts: ReactNode[] = [];

  // Bar lines and the time signature.
  if (bars) {
    parts.push(<text key="ts1" x={10} y={LINE_Y - 4} className="fb-rn-ts">{beatsPerBar}</text>);
    parts.push(<text key="ts2" x={10} y={LINE_Y + 14} className="fb-rn-ts">4</text>);
    for (let b = beatsPerBar; b < total - EPS; b += beatsPerBar) parts.push(<line key={`bar${b}`} x1={left + b * BEAT_W} x2={left + b * BEAT_W} y1={LINE_Y - 16} y2={LINE_Y + 16} className="fb-rn-bar" />);
    parts.push(<line key="end" x1={width - 6} x2={width - 6} y1={LINE_Y - 16} y2={LINE_Y + 16} className="fb-rn-bar" />);
  }
  parts.push(<line key="staff" x1={left - 4} x2={width - 6} y1={LINE_Y} y2={LINE_Y} className="fb-rn-line" />);

  let idx = 0;
  let t0 = 0;
  figures.forEach((f, fi) => {
    const notes = f.durations.map((d, k) => ({ d: Math.abs(d), rest: d < 0, t: t0 + f.durations.slice(0, k).reduce((s, x) => s + Math.abs(x), 0), i: idx + k }));
    const sounding = notes.filter((n) => !n.rest);
    const beamed = f.beats === 1 && sounding.length >= 2 && notes.every((n) => n.d < 1 - EPS);
    const twoBeams = (d: number) => d <= 0.25 + EPS || f.tuplet === 5;

    for (const n of notes) {
      const x = headX(n.t);
      const cls = `fb-rn-note ${n.i === now ? "fb-rn-note--now" : ""}`;
      if (n.rest) {
        if (n.d >= 1 - EPS) {
          parts.push(<path key={`r${n.i}`} className={`fb-rn-rest ${cls}`} d={`M${x - 2},${LINE_Y - 14} l6,7 l-6,6 l6,7 l-7,-2 l4,7`} />);
        } else {
          parts.push(<g key={`r${n.i}`} className={cls}><circle cx={x - 2} cy={LINE_Y - 6} r={2.6} className="fb-rn-fill" /><line x1={x - 2} y1={LINE_Y - 6} x2={x + 4} y2={LINE_Y - 9} className="fb-rn-stem" /><line x1={x + 4} y1={LINE_Y - 9} x2={x} y2={LINE_Y + 8} className="fb-rn-stem" /></g>);
        }
        continue;
      }
      const open = n.d >= 2 - EPS;
      parts.push(<ellipse key={`h${n.i}`} cx={x} cy={LINE_Y} rx={6.2} ry={4.4} transform={`rotate(-20 ${x} ${LINE_Y})`} className={`${cls} ${open ? "fb-rn-open" : "fb-rn-fill"}`} />);
      if (n.d < 4 - EPS) parts.push(<line key={`s${n.i}`} x1={x + 5.6} x2={x + 5.6} y1={LINE_Y - 2} y2={STEM_TOP} className={`fb-rn-stem ${cls}`} />);
      if (Math.abs(n.d - 0.75) < EPS || Math.abs(n.d - 1.5) < EPS) parts.push(<circle key={`d${n.i}`} cx={x + 11} cy={LINE_Y - 3} r={1.8} className="fb-rn-fill" />);
      // A note on its own that is shorter than a beat gets flags instead of a beam.
      if (!beamed && n.d < 1 - EPS) {
        const flags = twoBeams(n.d) ? 2 : 1;
        for (let k = 0; k < flags; k++) parts.push(<path key={`f${n.i}-${k}`} d={`M${x + 5.6},${STEM_TOP + k * 7} q8,6 6,16`} className="fb-rn-flag" />);
      }
    }

    if (beamed) {
      const xs = sounding.map((n) => headX(n.t) + 5.6);
      parts.push(<rect key={`b${fi}`} x={xs[0]} y={STEM_TOP} width={xs[xs.length - 1] - xs[0]} height={4} className="fb-rn-fill" />);
      sounding.forEach((n, k) => {
        if (!twoBeams(n.d)) return;
        const next = sounding[k + 1];
        const prev = sounding[k - 1];
        if (next && twoBeams(next.d)) parts.push(<rect key={`b2${n.i}`} x={xs[k]} y={STEM_TOP + 7} width={xs[k + 1] - xs[k]} height={4} className="fb-rn-fill" />);
        else if (!prev || !twoBeams(prev.d)) {
          const toward = next ? 9 : -9;
          parts.push(<rect key={`b2${n.i}`} x={Math.min(xs[k], xs[k] + toward)} y={STEM_TOP + 7} width={9} height={4} className="fb-rn-fill" />);
        }
      });
      if (f.tuplet) parts.push(<text key={`tu${fi}`} x={(xs[0] + xs[xs.length - 1]) / 2} y={STEM_TOP - 4} className="fb-rn-tuplet" textAnchor="middle">{f.tuplet}</text>);
      if (f.swing) parts.push(<text key={`sw${fi}`} x={(xs[0] + xs[xs.length - 1]) / 2} y={STEM_TOP - 4} className="fb-rn-tuplet" textAnchor="middle">swing</text>);
    }

    if (words) {
      notes.forEach((n, k) => {
        const x = headX(n.t);
        parts.push(<text key={`w${n.i}`} x={x} y={80} textAnchor="middle" className={`fb-rn-word ${n.i === now ? "fb-rn-word--now" : ""}`}>{n.rest ? "(shh)" : f.words[k]}</text>);
        parts.push(<text key={`c${n.i}`} x={x} y={97} textAnchor="middle" className="fb-rn-count">{f.count[k]}</text>);
      });
    }
    idx += notes.length;
    t0 += f.beats;
  });

  return (
    <svg className="fb-rhythm-notation" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={label ?? `Rhythm: ${all.map((o) => (o.rest ? "rest" : o.word)).join(" ")}`}>
      {parts}
    </svg>
  );
}
