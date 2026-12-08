import { startTrainerSession } from "../../../lib/trainerSession";
import { useAutoAdvance } from "../practiceClock";
import { useEffect, useMemo, useRef, useState } from "react";
import { Neck, type NeckMark } from "../Neck";
import { engine } from "../../../lib/fretboard/audio";
import {
  PROGRESSION_POOL,
  PROGRESSION_STARTER,
  SCALE_CLUES,
  SCALE_POOL,
  SCALE_STARTER,
  checkMelody,
  makeMelodyQuestion,
  makeProgressionQuestion,
  makeScaleQuestion,
  melodyLength,
  melodyNotes,
  playedBack,
  progressionChordNames,
  progressionLength,
  progressionNotes,
  scaleLength,
  scaleNotes,
  type MelodyQuestion,
  type ProgressionQuestion,
  type ScaleQuestion,
  type TimedNote,
} from "../../../lib/fretboard/earTraining";
import { findScale, plainName, wholeNeck } from "../../../lib/fretboard/theory";
import type { ToolProps } from "./TheoryTools";

type Mode = "scales" | "progressions" | "melody";
const MODES: { id: Mode; label: string }[] = [
  { id: "scales", label: "Scales & modes" },
  { id: "progressions", label: "Progressions" },
  { id: "melody", label: "Melody" },
];

const mod = (n: number, m: number) => ((n % m) + m) % m;
const noteName = (midi: number) => plainName(mod(midi, 12));

/** Plays notes and says which one is sounding until they've finished. */
function usePlayer(hear: ToolProps["hear"]) {
  const [playing, setPlaying] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  function play(notes: TimedNote[], seconds: number, what: string, detail: string) {
    hear(() => engine.playLater(notes), detail);
    setPlaying(what);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPlaying(null), seconds * 1000);
  }
  return { playing, play };
}

function Score({ right, asked }: { right: number; asked: number }) {
  if (asked === 0) return null;
  return <span className="fb-interval-score fb-ear-score">{right} of {asked} right</span>;
}

/** The chips that choose what's asked, with a starter set and "All". */
function PoolPicker({ label, all, starter, pool, onChange }: { label: string; all: string[]; starter: string[]; pool: string[]; onChange: (next: string[]) => void }) {
  return (
    <div className="fb-chip-row fb-interval-pool" role="group" aria-label={label}>
      <span className="fb-dim">Ask about:</span>
      {all.map((n) => {
        const on = pool.includes(n);
        return (
          <button key={n} className={`fb-chip fb-ear-pool-pick ${on ? "fb-chip--on" : ""}`} aria-pressed={on} onClick={() => onChange(on ? pool.filter((x) => x !== n) : all.filter((x) => pool.includes(x) || x === n))}>
            {n}
          </button>
        );
      })}
      <button className="btn-ghost" onClick={() => onChange(starter)}>Starter set</button>
      <button className="btn-ghost" onClick={() => onChange(all)}>All</button>
    </div>
  );
}

// ── Scales and modes ─────────────────────────────────────────────────────────

function ScaleEar({ hear }: ToolProps) {
  const { playing, play } = usePlayer(hear);
  const [pool, setPool] = useState(SCALE_STARTER);
  const [q, setQ] = useState<ScaleQuestion | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, asked: 0, streak: 0 });

  const ask = () => {
    startTrainerSession();
    const next = makeScaleQuestion(pool, Math.random, q ?? undefined);
    setQ(next);
    setPicked(null);
    play(scaleNotes(next), scaleLength(next), "question", "ear training, new scale");
  };
  const replay = () => { if (q) play(scaleNotes(q), scaleLength(q), "question", "ear training, played the scale again"); };
  const answer = (name: string) => {
    if (!q || picked !== null) return;
    const right = name === q.scale;
    setPicked(name);
    setScore((s) => ({ right: s.right + (right ? 1 : 0), asked: s.asked + 1, streak: right ? s.streak + 1 : 0 }));
    hear(() => {}, `ear training, ${q.scale}: ${right ? "right" : `answered ${name}`}`);
  };
  const hearYours = () => { if (q && picked) { const yours = { ...q, scale: picked }; play(scaleNotes(yours), scaleLength(yours), "yours", `ear training, compared with ${picked}`); } };
  const changePool = (next: string[]) => { setPool(next); setQ(null); setPicked(null); };

  const answered = q !== null && picked !== null;
  const right = answered && picked === q.scale;
  useAutoAdvance(answered && playing === null, ask);
  return (
    <section className="fretboard-about fb-ear-scales">
      <h3>Name the scale or mode</h3>
      <p className="fb-dim">You hear a scale played up from a random note. Pick which one it was; every answer says what to listen for.</p>
      <div className="fretboard-controls">
        <button className="btn-primary fb-ear-start" disabled={pool.length < 2 || playing === "question"} onClick={ask}>
          {playing === "question" && !answered && q ? "Playing…" : q ? "Next scale" : "Start"}
        </button>
        <button className="btn-secondary fb-ear-replay" disabled={!q || playing !== null} onClick={replay}>{playing === "question" ? "Playing…" : "Play it again"}</button>
        <Score {...score} />
      </div>
      <PoolPicker label="Scales to be asked" all={SCALE_POOL} starter={SCALE_STARTER} pool={pool} onChange={changePool} />
      {pool.length < 2 && <p className="fb-dim">Pick at least two scales to tell apart.</p>}
      {q && (
        <>
          <p className="fb-interval-question fb-ear-question">Which scale or mode was that?</p>
          <div className="fb-chip-row fb-ear-answers" role="group" aria-label="Your answer">
            {pool.map((n) => {
              const state = !answered ? "" : n === q.scale ? "fb-interval-answer--right" : n === picked ? "fb-interval-answer--wrong" : "";
              return <button key={n} className={`fb-chip fb-ear-answer ${state}`} disabled={answered} onClick={() => answer(n)}>{n}</button>;
            })}
          </div>
        </>
      )}
      {answered && (
        <div className={`fb-interval-feedback ${right ? "fb-interval-feedback--right" : "fb-interval-feedback--wrong"}`} role="status">
          <p><strong>{right ? "Right" : "Not quite"}:</strong> It was {q.scale}, starting on {noteName(q.rootMidi)}.</p>
          <p>{SCALE_CLUES[q.scale]}</p>
          {!right && <p className="fb-dim">You picked {picked}. {SCALE_CLUES[picked]}</p>}
          {!right && (
            <div className="fretboard-controls">
              <button className="btn-secondary" disabled={playing !== null} onClick={replay}>{playing === "question" ? "Playing…" : "Hear it again"}</button>
              <button className="btn-secondary" disabled={playing !== null} onClick={hearYours}>{playing === "yours" ? "Playing…" : "Hear yours"}</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ── Chord progressions ───────────────────────────────────────────────────────

function ProgressionEar({ hear }: ToolProps) {
  const { playing, play } = usePlayer(hear);
  const [pool, setPool] = useState(PROGRESSION_STARTER);
  const [q, setQ] = useState<ProgressionQuestion | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [score, setScore] = useState({ right: 0, asked: 0, streak: 0 });

  const ask = () => {
    startTrainerSession();
    const next = makeProgressionQuestion(pool, Math.random, q ?? undefined);
    setQ(next);
    setPicked(null);
    play(progressionNotes(next), progressionLength(next), "question", "ear training, new progression");
  };
  const replay = () => { if (q) play(progressionNotes(q), progressionLength(q), "question", "ear training, played the progression again"); };
  const answer = (name: string) => {
    if (!q || picked !== null) return;
    const right = name === q.name;
    setPicked(name);
    setScore((s) => ({ right: s.right + (right ? 1 : 0), asked: s.asked + 1, streak: right ? s.streak + 1 : 0 }));
    hear(() => {}, `ear training, ${q.name}: ${right ? "right" : `answered ${name}`}`);
  };
  const hearYours = () => { if (q && picked) { const yours = { ...q, name: picked }; play(progressionNotes(yours), progressionLength(yours), "yours", `ear training, compared with ${picked}`); } };
  const changePool = (next: string[]) => { setPool(next); setQ(null); setPicked(null); };

  const answered = q !== null && picked !== null;
  const right = answered && picked === q.name;
  useAutoAdvance(answered && playing === null, ask);
  return (
    <section className="fretboard-about fb-ear-progressions">
      <h3>Name the chord progression</h3>
      <p className="fb-dim">You hear four chords in a random key. Pick which progression it was; the answer shows its chords in the key you heard.</p>
      <div className="fretboard-controls">
        <button className="btn-primary fb-ear-start" disabled={pool.length < 2 || playing === "question"} onClick={ask}>
          {playing === "question" && !answered && q ? "Playing…" : q ? "Next progression" : "Start"}
        </button>
        <button className="btn-secondary fb-ear-replay" disabled={!q || playing !== null} onClick={replay}>{playing === "question" ? "Playing…" : "Play it again"}</button>
        <Score {...score} />
      </div>
      <PoolPicker label="Progressions to be asked" all={PROGRESSION_POOL} starter={PROGRESSION_STARTER} pool={pool} onChange={changePool} />
      {pool.length < 2 && <p className="fb-dim">Pick at least two progressions to tell apart.</p>}
      {q && (
        <>
          <p className="fb-interval-question fb-ear-question">Which chord progression was that?</p>
          <div className="fb-chip-row fb-ear-answers" role="group" aria-label="Your answer">
            {pool.map((n) => {
              const state = !answered ? "" : n === q.name ? "fb-interval-answer--right" : n === picked ? "fb-interval-answer--wrong" : "";
              return <button key={n} className={`fb-chip fb-ear-answer ${state}`} disabled={answered} onClick={() => answer(n)}>{n}</button>;
            })}
          </div>
        </>
      )}
      {answered && (
        <div className={`fb-interval-feedback ${right ? "fb-interval-feedback--right" : "fb-interval-feedback--wrong"}`} role="status">
          <p><strong>{right ? "Right" : "Not quite"}:</strong> It was {q.name}: {progressionChordNames(q).join(" – ")}.</p>
          {!right && <p className="fb-dim">You picked {picked}: {progressionChordNames({ ...q, name: picked }).join(" – ")} in the same key.</p>}
          {!right && (
            <div className="fretboard-controls">
              <button className="btn-secondary" disabled={playing !== null} onClick={replay}>{playing === "question" ? "Playing…" : "Hear it again"}</button>
              <button className="btn-secondary" disabled={playing !== null} onClick={hearYours}>{playing === "yours" ? "Playing…" : "Hear yours"}</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ── Melody ───────────────────────────────────────────────────────────────────

const MELODY_SCALES = ["Major (Ionian)", "Natural Minor (Aeolian)", "Major Pentatonic", "Minor Pentatonic", "Dorian", "Mixolydian"];

function MelodyEar({ tuning, scheme, highOnTop, dim, hear }: ToolProps) {
  const { playing, play } = usePlayer(hear);
  const [scale, setScale] = useState(MELODY_SCALES[0]);
  const [length, setLength] = useState(4);
  const [q, setQ] = useState<MelodyQuestion | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState({ right: 0, asked: 0, streak: 0 });

  const done = q !== null && picked.length >= q.midis.length;
  const result = q && done ? checkMelody(q, picked) : null;

  const ask = () => {
    startTrainerSession();
    const next = makeMelodyQuestion(scale, length, Math.random);
    setQ(next);
    setPicked([]);
    setRevealed(false);
    play(melodyNotes(next), melodyLength(next), "question", `ear training, new ${length}-note melody in ${scale}`);
  };
  const replay = () => { if (q) play(melodyNotes(q), melodyLength(q), "question", "ear training, played the melody again"); };
  const clear = () => { setPicked([]); };
  const onNote = (m: NeckMark) => {
    // Every click sounds the note; while a melody is waiting, it's also your next note.
    hear(() => engine.pluck(m.midi, m.string), `ear training, ${plainName(m.midi)}`);
    if (!q || done) return;
    const next = [...picked, m.midi];
    setPicked(next);
    if (next.length === q.midis.length) {
      const res = checkMelody(q, next);
      const all = res.correct === q.midis.length;
      setScore((s) => ({ right: s.right + (all ? 1 : 0), asked: s.asked + 1, streak: all ? s.streak + 1 : 0 }));
    }
  };

  useAutoAdvance(done && playing === null, ask);

  const rootPc = q ? mod(q.rootMidi, 12) : 0;
  const tones = useMemo(() => findScale(q?.scale ?? scale).tones, [q?.scale, scale]);
  const marks: NeckMark[] = useMemo(
    () => (q ? wholeNeck(tuning, rootPc, tones).map((m) => ({ ...m, inPosition: true })) : []),
    [q, tuning, rootPc, tones],
  );

  return (
    <>
      <section className="fretboard-about fb-ear-melody">
        <h3>Play the melody back</h3>
        <p className="fb-dim">You hear the key note, then a short melody in that scale. Find the notes on the neck and click them in order; the scale's notes are shown so you only have to hear which ones.</p>
        <div className="fretboard-controls">
          <label>
            Scale
            <select aria-label="Scale" value={scale} onChange={(e) => { setScale(e.target.value); setQ(null); setPicked([]); }}>
              {MELODY_SCALES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label>
            Notes
            <select aria-label="Notes" value={length} onChange={(e) => { setLength(Number(e.target.value)); setQ(null); setPicked([]); }}>
              {[3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <button className="btn-primary fb-ear-start" disabled={playing === "question"} onClick={ask}>
            {playing === "question" && q && picked.length === 0 ? "Playing…" : q ? "Next melody" : "Start"}
          </button>
          <button className="btn-secondary fb-ear-replay" disabled={!q || playing !== null} onClick={replay}>{playing === "question" ? "Playing…" : "Play it again"}</button>
          <Score {...score} />
        </div>
        {q && (
          <>
            <p className="fb-interval-question fb-ear-question">Play it back: click the {q.midis.length} notes on the neck in order. The key note is {noteName(q.rootMidi)}.</p>
            <div className="fb-chip-row fb-ear-picked" aria-label="Your notes">
              {q.midis.map((_, i) => {
                const mine = picked[i];
                const state = result ? (result.right[i] ? "fb-ear-picked--right" : "fb-ear-picked--wrong") : "";
                return (
                  <span key={i} className={`fb-chip fb-ear-picked-note ${mine === undefined ? "fb-ear-picked--empty" : ""} ${state}`}>
                    {mine === undefined ? i + 1 : noteName(mine)}
                  </span>
                );
              })}
            </div>
            <div className="fretboard-controls">
              <button className="btn-secondary fb-ear-clear" disabled={picked.length === 0} onClick={clear}>Clear my notes</button>
              <button className="btn-secondary fb-ear-hearmine" disabled={picked.length === 0 || playing !== null} onClick={() => play(playedBack(picked), picked.length * 0.6 + 0.8, "yours", "ear training, hear what you played")}>{playing === "yours" ? "Playing…" : "Hear mine"}</button>
              <button className="btn-ghost fb-ear-reveal" onClick={() => setRevealed(true)}>Show the notes</button>
            </div>
          </>
        )}
        {result && (
          <div className={`fb-interval-feedback ${result.correct === q!.midis.length ? "fb-interval-feedback--right" : "fb-interval-feedback--wrong"}`} role="status">
            <p><strong>{result.correct === q!.midis.length ? "Right" : "Not quite"}:</strong> {result.correct} of {q!.midis.length} notes right.</p>
            {result.correct !== q!.midis.length && <p className="fb-dim">Hear it again, then clear your notes and try once more.</p>}
          </div>
        )}
        {revealed && q && (
          <p className="fb-ear-answer-notes" role="status">The melody: {q.midis.map(noteName).join(" – ")} (in {q.scale} from {noteName(q.rootMidi)}).</p>
        )}
      </section>
      {q && (
        <section className="fretboard-about fb-ear-neck">
          <h3>{q.scale} from {noteName(q.rootMidi)}</h3>
          <Neck marks={marks} title={`${q.scale} melody`} tuning={tuning} labelFor={(m) => m.label} scheme={scheme} highOnTop={highOnTop} dimOpacity={dim} onNote={onNote} />
        </section>
      )}
    </>
  );
}

/** Ear training: hear scales, chord progressions and melodies, and name or play them back. */
export function EarTraining(props: ToolProps) {
  const [mode, setMode] = useState<Mode>("scales");
  return (
    <div className="fb-tool fb-ear">
      <div className="fb-chip-row" role="group" aria-label="What to train">
        {MODES.map((m) => (
          <button key={m.id} className={`fb-interval-mode fb-ear-mode ${mode === m.id ? "fb-interval-mode--on" : ""}`} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>
        ))}
      </div>
      {mode === "scales" && <ScaleEar {...props} />}
      {mode === "progressions" && <ProgressionEar {...props} />}
      {mode === "melody" && <MelodyEar {...props} />}
    </div>
  );
}
