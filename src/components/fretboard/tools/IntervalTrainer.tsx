import { startTrainerSession } from "../../../lib/trainerSession";
import { useAutoAdvance } from "../practiceClock";
import { useEffect, useMemo, useRef, useState } from "react";
import { Neck, type NeckMark } from "../Neck";
import { engine } from "../../../lib/fretboard/audio";
import {
  INTERVAL_INFO,
  STARTER_SET,
  demoShape,
  exampleFor,
  intervalInfo,
  intervalNotes,
  intervalShapes,
  makeIntervalQuestion,
  playLength,
  type Direction,
  type DirectionChoice,
  type IntervalQuestion,
  type IntervalShape,
} from "../../../lib/fretboard/intervalTrainer";
import { chromaticLabel, plainName } from "../../../lib/fretboard/theory";
import type { ToolProps } from "./TheoryTools";

const ALL = INTERVAL_INFO.map((i) => i.semis);
const DIR_WORD: Record<Direction, string> = { up: "up", down: "down", together: "played together" };
const STEPS = ["One at a time", "Where to play it", "Together"];
// When each learning step starts (ms), and when it's done.
const AT = { second: 1000, where: 2200, together: 4700, done: 6200 };

/** "Think of Star Wars main theme (John Williams): the first two notes." */
function reminder(semis: number, direction: Direction): string {
  const info = intervalInfo(semis);
  const ex = exampleFor(semis, direction);
  if (direction === "together") return `Together it sounds ${info.sound.charAt(0).toLowerCase()}${info.sound.slice(1)} Going up, think of ${info.up.song}: ${info.up.where}.`;
  if (!ex) return `No famous tune starts with it going down, so turn it around: going up, it's ${info.up.song} (${info.up.where}).`;
  return `Think of ${ex.song}: ${ex.where}.`;
}

const spotKey = (n: { string: number; fret: number }) => `${n.string}:${n.fret}`;

/**
 * Learn an interval (its two notes one at a time, every place it's played, then both
 * together, with a tune to remember it by), or quiz yourself on hearing them.
 */
export function IntervalTrainer({ tuning, scheme, highOnTop, dim, hear }: ToolProps) {
  const [mode, setMode] = useState<"learn" | "quiz">("learn");
  const timers = useRef<number[]>([]);
  const clearTimers = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  const later = (ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); };
  useEffect(() => clearTimers, []);

  // ── Learn ──
  const [sel, setSel] = useState(7);
  const [learnDir, setLearnDir] = useState<"up" | "down">("up");
  /** -1 before the first run, 0–2 the step running, 3 done. */
  const [step, setStep] = useState(-1);
  const [sounding, setSounding] = useState<string | null>(null);
  const [shapeFilter, setShapeFilter] = useState<string | null>(null);

  const rootPc = (((tuning[0] + 5) % 12) + 12) % 12;
  const shapes = useMemo(() => intervalShapes(tuning, rootPc, sel), [tuning, rootPc, sel]);
  const demo = demoShape(shapes);
  const shapeNames = [...new Set(shapes.map((p) => p.shape))];
  const info = intervalInfo(sel);
  const running = step >= 0 && step < 3;

  function learn(semis: number, dir: "up" | "down" = learnDir) {
    startTrainerSession();
    clearTimers();
    setMode("learn");
    setSel(semis);
    setLearnDir(dir);
    setShapeFilter(null);
    const pair = demoShape(intervalShapes(tuning, rootPc, semis));
    if (!pair) {
      setStep(3);
      return;
    }
    const [a, b] = dir === "up" ? [pair.root, pair.other] : [pair.other, pair.root];
    setStep(0);
    setSounding(spotKey(a));
    hear(() => engine.playLater([{ midi: a.midi, at: 0, string: a.string }, { midi: b.midi, at: AT.second / 1000, string: b.string }]), `interval trainer, learning the ${intervalInfo(semis).name} ${dir}`);
    later(AT.second, () => setSounding(spotKey(b)));
    later(AT.where, () => { setSounding(null); setStep(1); });
    later(AT.together, () => {
      setStep(2);
      hear(() => engine.playLater([{ midi: a.midi, at: 0, string: a.string }, { midi: b.midi, at: 0, string: b.string }]), `interval trainer, the ${intervalInfo(semis).name} together`);
    });
    later(AT.done, () => setStep(3));
  }

  function playShape(name: string) {
    const next = shapeFilter === name ? null : name;
    setShapeFilter(next);
    if (!next) return;
    const pair = demoShape(shapes.filter((p) => p.shape === next));
    if (pair) hear(() => engine.playLater([{ midi: pair.root.midi, at: 0, string: pair.root.string }, { midi: pair.other.midi, at: 0.6, string: pair.other.string }, { midi: pair.root.midi, at: 1.4, string: pair.root.string }, { midi: pair.other.midi, at: 1.4, string: pair.other.string }]), `interval trainer, ${info.name}: ${next}`);
  }

  // Step 1 (and before the first run) shows the one pair being played; after that, every place it's played.
  const shown: IntervalShape[] = step >= 1 ? shapes.filter((p) => !shapeFilter || p.shape === shapeFilter) : demo ? [demo] : [];
  const marks = new Map<string, NeckMark>();
  for (const p of shown) marks.set(spotKey(p.other), { ...p.other, label: chromaticLabel(sel), semis: sel % 12, inPosition: true, text: info.short });
  // A spot that is the root of any shape (the octave's top note can be) is marked R.
  for (const p of shown) marks.set(spotKey(p.root), { ...p.root, label: "1", semis: 0, inPosition: true, text: "R" });

  // ── Quiz ──
  const [pool, setPool] = useState<number[]>(ALL);
  const [dirChoice, setDirChoice] = useState<DirectionChoice>("up");
  const [q, setQ] = useState<IntervalQuestion | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState({ right: 0, asked: 0, streak: 0 });
  const [playing, setPlaying] = useState<string | null>(null);
  const playTimer = useRef<number | null>(null);
  useEffect(() => () => { if (playTimer.current !== null) window.clearTimeout(playTimer.current); }, []);

  function play(notes: { midi: number; at: number }[], direction: Direction, what: string, detail: string) {
    hear(() => engine.playLater(notes), detail);
    setPlaying(what);
    if (playTimer.current !== null) window.clearTimeout(playTimer.current);
    playTimer.current = window.setTimeout(() => setPlaying(null), playLength(direction) * 1000);
  }

  function ask() {
    startTrainerSession();
    const next = makeIntervalQuestion(pool, dirChoice, Math.random, q ?? undefined);
    setQ(next);
    setPicked(null);
    play(intervalNotes(next), next.direction, "question", "interval quiz, new interval");
  }

  function replay() {
    if (q) play(intervalNotes(q), q.direction, "question", "interval quiz, played it again");
  }

  function answer(semis: number) {
    if (!q || picked !== null) return;
    const right = semis === q.semis;
    setPicked(semis);
    setScore((s) => ({ right: s.right + (right ? 1 : 0), asked: s.asked + 1, streak: right ? s.streak + 1 : 0 }));
    hear(() => {}, `interval quiz, ${intervalInfo(q.semis).name} ${DIR_WORD[q.direction]}: ${right ? "right" : `answered ${intervalInfo(semis).name}`}`);
  }

  function hearYours() {
    if (!q || picked === null) return;
    const yours = { ...q, second: q.direction === "down" ? q.first - picked : q.first + picked };
    play(intervalNotes(yours), q.direction, "yours", `interval quiz, compared with ${intervalInfo(picked).name}`);
  }

  function changePool(next: number[]) {
    setPool([...next].sort((a, b) => a - b));
    setQ(null);
    setPicked(null);
  }

  const answered = q !== null && picked !== null;
  const right = answered && picked === q.semis;
  const canAsk = pool.length >= 2;
  useAutoAdvance(mode === "quiz" && answered && playing === null, ask);

  return (
    <div className="fb-tool fb-intervals">
      <div className="fb-chip-row" role="group" aria-label="Learn or quiz">
        <button className={`fb-interval-mode ${mode === "learn" ? "fb-interval-mode--on" : ""}`} aria-pressed={mode === "learn"} onClick={() => setMode("learn")}>Learn</button>
        <button className={`fb-interval-mode ${mode === "quiz" ? "fb-interval-mode--on" : ""}`} aria-pressed={mode === "quiz"} onClick={() => { clearTimers(); setStep((s) => (s >= 0 && s < 3 ? 3 : s)); setSounding(null); setMode("quiz"); }}>Quiz</button>
      </div>

      {mode === "learn" && (
        <>
          <section className="fretboard-about fb-interval-trainer">
            <h3>Learn an interval</h3>
            <p className="fb-dim">Pick an interval: you hear its two notes one at a time, see every place it's played, then hear both together.</p>
            <div className="fb-chip-row" role="group" aria-label="Interval to learn">
              {INTERVAL_INFO.map((i) => (
                <button key={i.semis} className={`fb-chip fb-interval-pick ${sel === i.semis ? "fb-chip--on" : ""}`} aria-pressed={sel === i.semis} onClick={() => learn(i.semis)}>
                  {i.name}
                </button>
              ))}
            </div>
            <div className="fretboard-controls">
              <label>
                One at a time
                <select aria-label="One at a time" value={learnDir} onChange={(e) => setLearnDir(e.target.value as "up" | "down")}>
                  <option value="up">Low then high (up)</option>
                  <option value="down">High then low (down)</option>
                </select>
              </label>
              <button className="btn-primary" disabled={running} onClick={() => learn(sel)}>
                {running ? "Training…" : step === -1 ? "Train this interval" : "Play it again"}
              </button>
            </div>
            <ol className="fb-interval-steps" aria-label="Steps">
              {STEPS.map((label, i) => (
                <li key={label} className={`fb-interval-step ${step === i ? "fb-interval-step--now" : step > i ? "fb-interval-step--done" : ""}`}>
                  {label}
                </li>
              ))}
            </ol>
            {step === 3 && (
              <p className="fb-interval-done" role="status">
                Done: the {info.name}{demo ? `, ${plainName(demo.root.midi)} to ${plainName(demo.other.midi)}` : ""}. Tap a shape below to hear it on its own, or any note on the neck.
              </p>
            )}
            <div className="fb-interval-song">
              <p><strong>{info.name}</strong> <span className="fb-dim">({info.short}, {info.semis} half step{info.semis === 1 ? "" : "s"})</span>: {info.sound}</p>
              <p>Going up: <strong>{info.up.song}</strong> <span className="fb-dim">({info.up.where})</span></p>
              <p>
                Going down: {info.down ? <><strong>{info.down.song}</strong> <span className="fb-dim">({info.down.where})</span></> : <span className="fb-dim">no famous tune starts with it; think of the upward one in reverse.</span>}
              </p>
            </div>
          </section>

          <section className="fretboard-about fb-interval-neck">
            <h3>{step >= 1 ? `Where to play the ${info.name} from ${plainName(rootPc)}` : `The ${info.name} from ${plainName(rootPc)}`}</h3>
            {step >= 1 && shapeNames.length > 0 && (
              <div className="fb-chip-row" role="group" aria-label="Shapes">
                {shapeNames.map((n) => (
                  <button key={n} className={`fb-chip fb-interval-shape ${shapeFilter === n ? "fb-chip--on" : ""}`} aria-pressed={shapeFilter === n} onClick={() => playShape(n)}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            {shapes.length === 0 && <p className="fb-dim">This interval doesn't fit under one hand in this tuning.</p>}
            <Neck
              marks={[...marks.values()]}
              title={`${info.name} interval`}
              tuning={tuning}
              labelFor={(m) => m.label}
              playing={sounding}
              scheme={scheme}
              highOnTop={highOnTop}
              dimOpacity={dim}
              onNote={(m) => hear(() => engine.pluck(m.midi, m.string), `interval trainer, ${plainName(m.midi)}`)}
            />
            <p className="fb-dim">R is the root, {info.short} the note {info.semis} half step{info.semis === 1 ? "" : "s"} above it; each shape fits under one hand. Across the G and B strings a shape moves up a fret, because those two strings are tuned a 3rd apart, not a 4th.</p>
          </section>
        </>
      )}

      {mode === "quiz" && (
        <section className="fretboard-about fb-interval-quiz">
          <h3>Quiz your ear</h3>
          <div className="fretboard-controls">
            <label>
              Direction
              <select aria-label="Direction" value={dirChoice} onChange={(e) => { setDirChoice(e.target.value as DirectionChoice); setQ(null); setPicked(null); }}>
                <option value="up">Up (low then high)</option>
                <option value="down">Down (high then low)</option>
                <option value="together">Together</option>
                <option value="mixed">Mixed</option>
              </select>
            </label>
            <button className="btn-primary" disabled={!canAsk || playing === "question"} onClick={ask}>
              {playing === "question" && !answered && q ? "Playing…" : q ? "Next interval" : "Start"}
            </button>
            <button className="btn-secondary" disabled={!q || playing !== null} onClick={replay}>
              {playing === "question" ? "Playing…" : "Play it again"}
            </button>
            {score.asked > 0 && (
              <span className="fb-interval-score">
                {score.right} of {score.asked} right{score.streak > 1 ? ` · ${score.streak} in a row` : ""}
              </span>
            )}
          </div>

          <div className="fb-chip-row fb-interval-pool" role="group" aria-label="Intervals to be asked">
            <span className="fb-dim">Ask about:</span>
            {INTERVAL_INFO.map((i) => {
              const on = pool.includes(i.semis);
              return (
                <button key={i.semis} className={`fb-chip fb-interval-quiz-pick ${on ? "fb-chip--on" : ""}`} aria-pressed={on} onClick={() => changePool(on ? pool.filter((s) => s !== i.semis) : [...pool, i.semis])}>
                  {i.name}
                </button>
              );
            })}
            <button className="btn-ghost" onClick={() => changePool(STARTER_SET)} title="Major 2nd, Major 3rd, Perfect 4th, Perfect 5th and the octave: the easiest to tell apart">Starter set</button>
            <button className="btn-ghost" onClick={() => changePool(ALL)}>All</button>
          </div>
          {!canAsk && <p className="fb-dim">Pick at least two intervals to tell apart.</p>}

          {q && (
            <>
              <p className="fb-interval-question">Which interval was that{q.direction === "together" ? ", played together" : `, going ${q.direction}`}?</p>
              <div className="fb-chip-row fb-interval-answers" role="group" aria-label="Your answer">
                {pool.map((s) => {
                  const state = !answered ? "" : s === q.semis ? "fb-interval-answer--right" : s === picked ? "fb-interval-answer--wrong" : "";
                  return (
                    <button key={s} className={`fb-chip fb-interval-answer ${state}`} disabled={answered} onClick={() => answer(s)}>
                      {intervalInfo(s).name}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {answered && (
            <div className={`fb-interval-feedback ${right ? "fb-interval-feedback--right" : "fb-interval-feedback--wrong"}`} role="status">
              <p>
                <strong>{right ? "Right" : "Not quite"}:</strong> it was a {intervalInfo(q.semis).name} {DIR_WORD[q.direction]} ({plainName(q.first)} to {plainName(q.second)}, {q.semis} half step{q.semis === 1 ? "" : "s"}).
              </p>
              <p>{reminder(q.semis, q.direction)}</p>
              {!right && <p className="fb-dim">You picked the {intervalInfo(picked).name}. {reminder(picked, q.direction)}</p>}
              <div className="fretboard-controls">
                {!right && (
                  <>
                    <button className="btn-secondary" disabled={playing !== null} onClick={replay}>{playing === "question" ? "Playing…" : "Hear it again"}</button>
                    <button className="btn-secondary" disabled={playing !== null} onClick={hearYours}>{playing === "yours" ? "Playing…" : "Hear yours"}</button>
                  </>
                )}
                <button className="btn-ghost" onClick={() => learn(q.semis, q.direction === "down" ? "down" : "up")}>Learn the {intervalInfo(q.semis).name}</button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="fretboard-about fb-interval-ref">
        <h3>Every interval, with a song to remember it by</h3>
        <table className="fb-interval-table">
          <thead>
            <tr><th>Interval</th><th>Going up</th><th>Going down</th><th></th></tr>
          </thead>
          <tbody>
            {INTERVAL_INFO.map((i) => (
              <tr key={i.semis} className={`fb-interval-ref__row ${mode === "learn" && sel === i.semis ? "fb-interval-ref__row--on" : ""}`}>
                <td>
                  <strong>{i.name}</strong> <span className="fb-dim">{i.short} · {i.semis} half step{i.semis === 1 ? "" : "s"}</span>
                  <div className="fb-dim">{i.sound}</div>
                </td>
                <td>{i.up.song}<div className="fb-dim">{i.up.where}</div></td>
                <td>{i.down ? <>{i.down.song}<div className="fb-dim">{i.down.where}</div></> : <span className="fb-dim">–</span>}</td>
                <td><button className="btn-ghost" aria-label={`Train the ${i.name}`} onClick={() => learn(i.semis)}>Train</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
