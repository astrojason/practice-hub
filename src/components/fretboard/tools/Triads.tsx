import { startTrainerSession } from "../../../lib/trainerSession";
import { useOnPracticeEnd } from "../practiceClock";
import { useEffect, useMemo, useState } from "react";
import { ChordBox } from "../ChordBox";
import { Neck, type NeckMark } from "../Neck";
import { engine, type SeqEvent } from "../../../lib/fretboard/audio";
import { TRIAD_TYPES, stringSets, triadShapes, type TriadShape } from "../../../lib/fretboard/triads";
import { CHORDS, KEYS, plainName, type Voicing } from "../../../lib/fretboard/theory";
import type { ToolProps } from "./TheoryTools";

const mod = (n: number, m: number) => ((n % m) + m) % m;
const BEAT = 60 / 76;

/** Triads on each set of three strings: every inversion up the neck. */
export function Triads({ tuning, scheme, highOnTop, dim, hear }: ToolProps) {
  const sets = useMemo(() => stringSets(tuning), [tuning]);
  const [root, setRoot] = useState(0);
  const [type, setType] = useState(0);
  const [setIdx, setSetIdx] = useState(Math.max(0, sets.length - 1));
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);

  const set = sets[Math.min(setIdx, sets.length - 1)];
  const chordIdx = TRIAD_TYPES[type].chord;
  const tones = CHORDS[chordIdx].tones;
  const shapes = useMemo(() => (set ? triadShapes(tuning, set.strings, root, chordIdx) : []), [tuning, set, root, chordIdx]);
  const name = plainName(root) + CHORDS[chordIdx].symbol;
  const current = shapes[Math.min(sel, shapes.length - 1)];

  useOnPracticeEnd(stop);

  // Stop the sound when leaving the tool.
  useEffect(() => () => { if (engine.playing) engine.stop(); }, []);

  function reset(fn: () => void) {
    if (playing) stop();
    fn();
    setSel(0);
  }

  const voicingOf = (sh: TriadShape): Voicing => {
    const frets: (number | null)[] = tuning.map(() => null);
    sh.notes.forEach(([s, f]) => { frets[s] = f; });
    return { frets, bassString: sh.notes[0][0], score: 0 };
  };

  function strum(i: number) {
    const sh = shapes[i];
    if (!sh) return;
    setSel(i);
    hear(() => engine.strumNow(sh.notes.map(([s, f]) => ({ midi: tuning[s] + f, string: s })), 0.04), `triads, ${name} ${sh.inversionName} on ${set.name.toLowerCase()} (fret ${sh.lowFret})`);
  }

  function playAll() {
    if (shapes.length === 0) return;
    startTrainerSession();
    // Up the neck and back down, each shape rolled then struck together.
    const order = [...shapes.keys(), ...[...shapes.keys()].reverse().slice(1)];
    const events: SeqEvent[] = [];
    order.forEach((i, k) => {
      const t = k * 2 * BEAT;
      events.push({ time: t, kind: { type: "marker", code: String(i) } });
      shapes[i].notes.forEach(([s, f], j) => {
        events.push({ time: t + j * (BEAT / 2), kind: { type: "note", midi: tuning[s] + f, string: s, velocity: 0.7 } });
        events.push({ time: t + 1.5 * BEAT + j * 0.03, kind: { type: "note", midi: tuning[s] + f, string: s, velocity: 0.8 } });
      });
    });
    hear(() => {
      engine.play({
        events,
        length: order.length * 2 * BEAT,
        loop: false,
        onMarker: (code) => setSel(parseInt(code)),
        onEnd: () => setPlaying(false),
      });
      setPlaying(true);
    }, `triads, ${name} up the neck on ${set.name.toLowerCase()}`);
  }

  function stop() {
    engine.stop();
    setPlaying(false);
  }

  // Every shape on the string set is on the neck; the chosen one is bright.
  const marks = new Map<string, NeckMark>();
  for (const sh of shapes) {
    for (const [s, f] of sh.notes) {
      const midi = tuning[s] + f;
      const t = tones.find((x) => mod(root + x.semis, 12) === mod(midi, 12));
      const key = `${s}:${f}`;
      const on = current === sh;
      if (marks.has(key) && !on) continue;
      marks.set(key, { string: s, fret: f, midi, label: t?.label ?? "1", semis: t?.semis ?? 0, inPosition: on, text: t?.label === "1" ? "R" : t?.label });
    }
  }

  return (
    <div className="fb-tool fb-triads">
      <div className="fretboard-keys" role="group" aria-label="Root">
        {KEYS.map((k, i) => (
          <button key={k} className={`fb-key ${i === root ? "active" : ""}`} onClick={() => reset(() => setRoot(i))}>{k}</button>
        ))}
      </div>
      <div className="fretboard-controls">
        <label>
          Triad
          <select aria-label="Triad" value={type} onChange={(e) => reset(() => setType(parseInt(e.target.value)))}>
            {TRIAD_TYPES.map((t, i) => <option key={t.name} value={i}>{t.name}</option>)}
          </select>
        </label>
        <label>
          Strings
          <select aria-label="String set" value={setIdx} onChange={(e) => reset(() => setSetIdx(parseInt(e.target.value)))}>
            {sets.map((s, i) => <option key={s.name} value={i}>{s.name}</option>)}
          </select>
        </label>
        {playing ? (
          <button className="btn-secondary" onClick={stop}>Stop</button>
        ) : (
          <button className="btn-primary" disabled={shapes.length === 0} onClick={playAll}>Play up the neck</button>
        )}
        {playing && <span className="fb-dim" role="status">Playing {current?.inversionName.toLowerCase()} at fret {current?.lowFret}…</span>}
      </div>

      <Neck
        marks={[...marks.values()]}
        title={`${name} triads`}
        tuning={tuning}
        labelFor={(m) => m.label}
        scheme={scheme}
        highOnTop={highOnTop}
        dimOpacity={dim}
        onNote={(m) => hear(() => engine.pluck(m.midi, m.string), `triads, ${plainName(m.midi)}`)}
      />

      {shapes.length === 0 ? (
        <p className="fb-dim">No closed {name} shape fits on these strings within four frets.</p>
      ) : (
        <div className="fb-triad-shapes" role="list" aria-label={`${name} shapes`}>
          {shapes.map((sh, i) => (
            <div key={i} role="listitem" className={`fb-triad-shape ${current === sh ? "fb-triad-shape--on" : ""}`} onClick={() => strum(i)}>
              <div className="fb-triad-shape__head">
                <strong>{sh.inversionName}</strong>
                <span className="fb-dim">fret {sh.lowFret}</span>
              </div>
              <ChordBox voicing={voicingOf(sh)} tones={tones} root={root} tuning={tuning} scheme={scheme} />
              <div className="fb-triad-shape__order" title="Lowest string first">{sh.order.join(" ")}</div>
            </div>
          ))}
        </div>
      )}

      <section className="fretboard-about">
        <h3>How the inversions connect</h3>
        <p>
          A triad has three notes, so on three strings each note gets one string. Which note is lowest names the shape: the root (root position), the 3rd (1st inversion) or the 5th (2nd inversion).
        </p>
        <p>
          Going up one string set, each shape takes the lowest note of the one before and moves it up an octave, so the order is root position, 1st inversion, 2nd inversion, then root position again twelve frets higher. Learn the three shapes on one set, then the next set over: that covers the whole neck with small, movable chords you can comp with, solo from, or slide between in a song.
        </p>
        <p className="fb-dim">Click a shape to strum it. The numbers under each one are its notes from the lowest string up.</p>
      </section>
    </div>
  );
}
