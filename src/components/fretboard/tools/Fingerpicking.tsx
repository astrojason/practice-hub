import { startTrainerSession } from "../../../lib/trainerSession";
import { useOnPracticeEnd } from "../practiceClock";
import { useEffect, useMemo, useState } from "react";
import { ChordBox } from "../ChordBox";
import { engine, type SeqEvent } from "../../../lib/fretboard/audio";
import { PICK_PATTERNS, countText, patternNotes, patternText, type PickNote } from "../../../lib/fretboard/fingerpicking";
import { chordRoot, presetChords, progVoicings } from "../../../lib/fretboard/progression";
import { CHORDS, KEYS, PROGRESSIONS, plainName } from "../../../lib/fretboard/theory";
import type { ToolProps } from "./TheoryTools";

const FINGER_NAMES: Record<string, string> = { p: "thumb", p2: "thumb (alternate bass)", i: "index", m: "middle", a: "ring" };
const DEFAULT_PROG = Math.max(0, PROGRESSIONS.findIndex((p) => p.name.startsWith("I – V – vi – IV")));

/** Common fingerpicking patterns, written as tab and played over a progression. */
export function Fingerpicking({ tuning, scheme, highOnTop, hear }: ToolProps) {
  const [patternId, setPatternId] = useState("pima");
  const [key, setKey] = useState(7);
  const [progIdx, setProgIdx] = useState(DEFAULT_PROG);
  const [bpm, setBpm] = useState(70);
  const [bars, setBars] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [chordAt, setChordAt] = useState(0);
  const [slotAt, setSlotAt] = useState<number | null>(null);

  const pattern = PICK_PATTERNS.find((p) => p.id === patternId) ?? PICK_PATTERNS[0];
  const chords = useMemo(() => presetChords(progIdx), [progIdx]);
  const voicings = useMemo(() => progVoicings({ tuning, key, chords, nearFret: 0 }), [tuning, key, chords]);
  const names = chords.map((c) => plainName(chordRoot(key, c)) + CHORDS[c.chord].symbol);
  const shownIdx = Math.min(chordAt, chords.length - 1);
  const shown = voicings[shownIdx];
  const notes: PickNote[] = shown ? patternNotes(pattern, shown, tuning) : [];
  const counts = countText(pattern);

  useEffect(() => () => { if (engine.playing) engine.stop(); }, []);

  function stop() {
    engine.stop();
    setPlaying(false);
    setSlotAt(null);
  }

  useOnPracticeEnd(stop);

  function change(fn: () => void) {
    if (playing) stop();
    fn();
  }

  function play() {
    startTrainerSession();
    const beat = 60 / bpm;
    const step = beat / pattern.perBeat;
    const barLen = pattern.slots * step;
    const beatsPerBar = pattern.slots / pattern.perBeat;
    const countIn = beatsPerBar * beat;
    const events: SeqEvent[] = [];
    for (let b = 0; b < beatsPerBar; b++) events.push({ time: b * beat, kind: { type: "click", accent: b === 0 } });
    let t = countIn;
    voicings.forEach((v, ci) => {
      for (let bar = 0; bar < bars; bar++) {
        const ns = v ? patternNotes(pattern, v, tuning) : [];
        for (let s = 0; s < pattern.slots; s++) events.push({ time: t + s * step, kind: { type: "marker", code: `${ci}:${s}` } });
        for (const n of ns) {
          const bass = n.finger === "p" || n.finger === "p2";
          events.push({ time: t + n.slot * step, kind: { type: "note", midi: tuning[n.string] + n.fret, string: n.string, velocity: bass ? 0.8 : 0.6 } });
        }
        t += barLen;
      }
    });
    hear(() => {
      engine.play({
        events,
        length: t,
        loop: true,
        loopFrom: countIn,
        onMarker: (code) => {
          const [c, s] = code.split(":").map((x) => parseInt(x));
          setChordAt(c);
          setSlotAt(s);
        },
      });
      setPlaying(true);
      setChordAt(0);
    }, `fingerpicking, ${pattern.name} over ${names.join(" ")} at ${bpm} bpm`);
  }

  // Tab rows: the highest string on top unless the neck is turned over.
  const rows = tuning.map((_, s) => s);
  if (highOnTop) rows.reverse();

  return (
    <div className="fb-tool fb-fingerpick">
      <div className="fb-chip-row" role="group" aria-label="Pattern">
        {PICK_PATTERNS.map((p) => (
          <button key={p.id} className={`fb-chip fb-pick-pattern ${p.id === patternId ? "fb-chip--on" : ""}`} aria-pressed={p.id === patternId} onClick={() => change(() => setPatternId(p.id))}>
            {p.name}
          </button>
        ))}
      </div>

      <section className="fretboard-about fb-pick-about">
        <h3>{pattern.name} <span className="fb-dim">{pattern.meter}</span></h3>
        <p className="fb-pick-text">{patternText(pattern)}</p>
        <p>{pattern.about}</p>
        {pattern.songs.length > 0 && <p className="fb-dim">Heard in: {pattern.songs.join(", ")}.</p>}
        <p className="fb-dim">p = thumb · i = index · m = middle · a = ring. A + joins notes plucked together (a pinch); – is a rest.</p>
      </section>

      <div className="fretboard-controls">
        <label>
          Key
          <select aria-label="Key" value={key} onChange={(e) => change(() => setKey(parseInt(e.target.value)))}>
            {KEYS.map((k, i) => <option key={k} value={i}>{k}</option>)}
          </select>
        </label>
        <label>
          Progression
          <select aria-label="Progression" value={progIdx} onChange={(e) => change(() => { setProgIdx(parseInt(e.target.value)); setChordAt(0); })}>
            {PROGRESSIONS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
          </select>
        </label>
        <label>
          Bars per chord
          <select aria-label="Bars per chord" value={bars} onChange={(e) => change(() => setBars(parseInt(e.target.value)))}>
            {[1, 2, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>
          Tempo
          <input type="number" aria-label="Fingerpicking tempo (bpm)" min={30} max={200} value={bpm} onChange={(e) => change(() => setBpm(Math.max(30, Math.min(200, parseInt(e.target.value) || 30))))} />
        </label>
        {playing ? <button className="btn-secondary" onClick={stop}>Stop</button> : <button className="btn-primary" onClick={play}>Play</button>}
      </div>

      <div className="fb-chip-row" role="group" aria-label="Chords">
        {names.map((n, i) => (
          <button
            key={i}
            className={`fb-chip ${i === shownIdx ? "fb-chip--on" : ""}`}
            disabled={playing}
            onClick={() => {
              setChordAt(i);
              const v = voicings[i];
              if (v) hear(() => engine.playLater(patternNotes(pattern, v, tuning).map((x) => ({ midi: tuning[x.string] + x.fret, at: (x.slot * 60) / bpm / pattern.perBeat, string: x.string }))), `fingerpicking, ${pattern.name} on ${n}`);
            }}
          >
            {n}
          </button>
        ))}
      </div>

      <div className="fb-tool-columns">
        <section className="fretboard-about">
          <h3>{names[shownIdx]}{playing ? " (playing)" : ""}</h3>
          {shown ? (
            <div className="fb-pick-grid" role="table" aria-label={`${pattern.name} on ${names[shownIdx]}`}>
              {rows.map((s) => (
                <div key={s} className="fb-pick-row" role="row">
                  <span className="fb-pick-string" role="rowheader">{plainName(tuning[s])}</span>
                  {Array.from({ length: pattern.slots }, (_, k) => {
                    const n = notes.find((x) => x.slot === k && x.string === s);
                    return (
                      <span key={k} role="cell" className={`fb-pick-cell ${n ? "fb-pick-cell--on" : ""} ${slotAt === k ? "fb-pick-col--now" : ""}`} title={n ? `${FINGER_NAMES[n.finger]}, fret ${n.fret}` : undefined}>
                        {n ? n.fret : ""}
                      </span>
                    );
                  })}
                </div>
              ))}
              <div className="fb-pick-line fb-pick-row--fingers" aria-hidden>
                <span className="fb-pick-string" />
                {pattern.steps.map((fs, k) => (
                  <span key={k} className={`fb-pick-cell ${slotAt === k ? "fb-pick-col--now" : ""}`}>{fs.map((f) => (f === "p2" ? "p" : f)).join("+")}</span>
                ))}
              </div>
              <div className="fb-pick-line fb-pick-row--count" aria-hidden>
                <span className="fb-pick-string" />
                {counts.map((c, k) => <span key={k} className="fb-pick-cell">{c}</span>)}
              </div>
            </div>
          ) : (
            <p className="fb-dim">No shape for this chord in this tuning.</p>
          )}
        </section>
        <section className="fretboard-about">
          <h3>The shape</h3>
          {shown && <ChordBox voicing={shown} tones={CHORDS[chords[shownIdx].chord].tones} root={chordRoot(key, chords[shownIdx])} tuning={tuning} scheme={scheme} />}
          <p className="fb-dim">Hold the whole shape down and let the notes ring into each other. Start slowly with the thumb alone, then add the fingers.</p>
        </section>
      </div>
    </div>
  );
}
