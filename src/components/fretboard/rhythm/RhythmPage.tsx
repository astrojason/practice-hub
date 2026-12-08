import { startTrainerSession } from "../../../lib/trainerSession";
import { useAutoAdvance, useOnPracticeEnd } from "../practiceClock";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { RhythmNotation } from "./RhythmNotation";
import { engine, type SeqEvent } from "../../../lib/fretboard/audio";
import {
  FIGURES,
  LEVELS,
  STRUM_PATTERNS,
  SUBDIVISIONS,
  SUBDIV_PLANS,
  loadRhythmProgress,
  makeRhythm,
  onsets,
  randomSubdivisions,
  recordTapScore,
  sameRhythm,
  scoreTaps,
  strokeTimes,
  strumCount,
  type RhythmFigure,
  type RhythmProgress,
  type TapScore,
} from "../../../lib/fretboard/rhythm";
import { CHORDS, chordIndex, chordVoicings, voicingNotes } from "../../../lib/fretboard/theory";

export interface RhythmProps {
  tuning: number[];
  /** Run something that makes sound; a failure is shown, and the activity is logged with `detail`. */
  hear: (action: () => void, detail: string) => void;
  onError: (message: string) => void;
}

type Part = "learn" | "tap" | "read" | "subdiv" | "strum";
const PARTS: { id: Part; label: string; blurb: string }[] = [
  { id: "learn", label: "Learn", blurb: "Every note value, written out, with a word to say along with it" },
  { id: "tap", label: "Tap it back", blurb: "Hear a rhythm, then tap it back in time and see how close you were" },
  { id: "read", label: "Read it", blurb: "Hear a rhythm and pick the one that's written out" },
  { id: "subdiv", label: "Subdivisions", blurb: "Switch between 1, 2, 3 and 4 notes a beat without losing the pulse" },
  { id: "strum", label: "Strumming", blurb: "Common strumming patterns, down and up, with the count" },
];

const RHYTHM_NOTE = 76;

/** Events for a rhythm: one note per sounding onset, a click per beat, and a marker per onset. */
function rhythmEvents(figs: RhythmFigure[], beat: number, from: number, opts: { notes: boolean; clicks: boolean; marks: string }): SeqEvent[] {
  const ev: SeqEvent[] = [];
  const total = figs.reduce((s, f) => s + f.beats, 0);
  onsets(figs).forEach((o, i) => {
    const t = from + o.time * beat;
    if (opts.marks) ev.push({ time: t, kind: { type: "marker", code: `${opts.marks}:${i}` } });
    if (opts.notes && !o.rest) ev.push({ time: t, kind: { type: "note", midi: RHYTHM_NOTE, string: -1, velocity: o.time % 1 === 0 ? 0.85 : 0.7 } });
  });
  if (opts.clicks) for (let b = 0; b < total; b++) ev.push({ time: from + b * beat, kind: { type: "click", accent: b % 4 === 0 } });
  return ev;
}

const countIn = (beat: number, from = 0): SeqEvent[] => Array.from({ length: 4 }, (_, b) => ({ time: from + b * beat, kind: { type: "click", accent: b === 0 } }));

/** Rhythm training: note values with their words, tap-back, reading, subdivisions and strumming. */
export function RhythmPage({ tuning, hear, onError }: RhythmProps) {
  const [part, setPart] = useState<Part>("learn");
  const [bpm, setBpm] = useState(90);
  const [level, setLevel] = useState(1);
  const [progress, setProgress] = useState<RhythmProgress>(() => {
    const r = loadRhythmProgress();
    return r.progress;
  });

  // A saved-progress read error is shown once.
  useEffect(() => {
    const r = loadRhythmProgress();
    if (r.error) onError(r.error);
  }, [onError]);

  // Stop the sound when switching parts or leaving the page.
  useEffect(() => () => { if (engine.playing) engine.stop(); }, [part]);

  const beat = 60 / bpm;
  const common = { beat, bpm, level, hear, onError };

  return (
    <div className="fb-rhythm" data-testid="fb-rhythm">
      <div className="fb-tool-tabs" role="tablist" aria-label="Rhythm">
        {PARTS.map((p) => (
          <button key={p.id} role="tab" aria-selected={part === p.id} title={p.blurb} className={`fb-tool-tab fb-rhythm-tab ${part === p.id ? "active" : ""}`} onClick={() => setPart(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
      <p className="fb-dim fb-tools__blurb">{PARTS.find((p) => p.id === part)?.blurb}</p>
      <div className="fretboard-controls">
        <label>
          Tempo
          <input type="number" aria-label="Tempo (bpm)" min={40} max={220} value={bpm} onChange={(e) => setBpm(Math.max(40, Math.min(220, parseInt(e.target.value) || 40)))} />
        </label>
        {(part === "tap" || part === "read") && (
          <label>
            Level
            <select aria-label="Level" value={level} onChange={(e) => setLevel(parseInt(e.target.value))}>
              {LEVELS.map((l) => <option key={l.n} value={l.n}>{l.n}. {l.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {part === "learn" && <Learn {...common} progress={progress} />}
      {part === "tap" && <TapBack {...common} progress={progress} setProgress={setProgress} />}
      {part === "read" && <ReadIt {...common} />}
      {part === "subdiv" && <Subdivisions {...common} />}
      {part === "strum" && <Strumming {...common} tuning={tuning} />}
    </div>
  );
}

interface PartProps {
  beat: number;
  bpm: number;
  level: number;
  hear: RhythmProps["hear"];
  onError: RhythmProps["onError"];
}

// ── Learn ────────────────────────────────────────────────────────────────────

function Learn({ beat, bpm, hear, progress }: PartProps & { progress: RhythmProgress }) {
  const [playing, setPlaying] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);

  function play(f: RhythmFigure) {
    const reps = Math.max(1, Math.floor(4 / f.beats));
    const figs = Array.from({ length: reps }, () => f);
    const from = 4 * beat;
    const events = [...countIn(beat), ...rhythmEvents(figs, beat, from, { notes: true, clicks: true, marks: "n" })];
    hear(() => {
      engine.play({
        events,
        length: from + reps * f.beats * beat,
        loop: false,
        onMarker: (code) => setNow(parseInt(code.split(":")[1]) % f.durations.length),
        onEnd: () => { setPlaying(null); setNow(null); },
      });
      setPlaying(f.id);
    }, `rhythm, heard the ${f.name.toLowerCase()} (${f.word}) at ${bpm} bpm`);
  }

  return (
    <div className="fb-rhythm-learn">
      <p className="fb-dim">
        Say the word out loud with each note: the syllables fall exactly where the notes do. Then clap or strum it while you say it, and finally just think the word. The count underneath is how a teacher would count it.
      </p>
      {LEVELS.map((l) => (
        <section key={l.n} className="fretboard-about fb-rhythm-level">
          <h3>
            Level {l.n}: {l.name}
            {progress[l.n] && <span className="fb-dim fb-rhythm-best"> · best tap-back {progress[l.n].best}% ({progress[l.n].tries} tr{progress[l.n].tries === 1 ? "y" : "ies"})</span>}
          </h3>
          <p className="fb-dim">{l.about}</p>
          <div className="fb-rhythm-figures">
            {l.figures.map((id) => {
              const f = FIGURES.find((x) => x.id === id)!;
              const on = playing === f.id;
              return (
                <div key={id} className={`fb-rhythm-figure ${on ? "fb-rhythm-figure--on" : ""}`}>
                  <div className="fb-rhythm-figure__name">{f.name}</div>
                  <RhythmNotation figures={[f]} bars={false} now={on ? now : null} label={`${f.name}: ${f.word}`} />
                  <div className="fb-rhythm-word">{f.word}</div>
                  <div className="fb-rhythm-count fb-dim">{f.count.join(" ")}</div>
                  <p className="fb-rhythm-about">{f.about}</p>
                  <button className="btn-secondary" disabled={playing !== null} onClick={() => play(f)}>{on ? "Playing…" : "Hear it"}</button>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

// ── Tap it back ──────────────────────────────────────────────────────────────

type Phase = "idle" | "listen" | "turn" | "done";

function TapBack({ beat, bpm, level, hear, onError, progress, setProgress }: PartProps & { progress: RhythmProgress; setProgress: (p: RhythmProgress) => void }) {
  const [bars, setBars] = useState(1);
  const [showNotes, setShowNotes] = useState(true);
  const [rhythm, setRhythm] = useState<RhythmFigure[] | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [now, setNow] = useState<number | null>(null);
  const [result, setResult] = useState<{ score: TapScore; expected: number[]; taps: number[]; start: number; length: number } | null>(null);
  const taps = useRef<number[]>([]);
  const plan = useRef<{ expected: number[]; tolerance: number; start: number; length: number } | null>(null);
  const phaseRef = useRef<Phase>("idle");
  phaseRef.current = phase;

  function tap() {
    if (phaseRef.current !== "turn") return;
    taps.current.push(engine.now() - engine.latency());
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.code !== "Space" && e.key !== " ") return;
      if (phaseRef.current === "listen" || phaseRef.current === "turn") e.preventDefault();
      if (e.repeat) return;
      tap();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function start(figs: RhythmFigure[]) {
    startTrainerSession();
    const total = figs.reduce((s, f) => s + f.beats, 0);
    const listenLen = 4 * beat + total * beat;
    const turnFrom = listenLen + 4 * beat;
    const events: SeqEvent[] = [
      ...countIn(beat),
      ...rhythmEvents(figs, beat, 4 * beat, { notes: true, clicks: true, marks: "n" }),
      { time: listenLen, kind: { type: "marker", code: "phase:turn" } },
      ...countIn(beat, listenLen),
      ...rhythmEvents(figs, beat, turnFrom, { notes: false, clicks: true, marks: "" }),
    ];
    const length = turnFrom + total * beat;
    taps.current = [];
    setResult(null);
    setRhythm(figs);
    hear(() => {
      const t0 = engine.play({
        events,
        length,
        loop: false,
        onMarker: (code) => {
          if (code === "phase:turn") {
            setPhase("turn");
            setNow(null);
          } else setNow(parseInt(code.split(":")[1]));
        },
        onEnd: finish,
      });
      const ex = onsets(figs).filter((o) => !o.rest).map((o) => t0 + turnFrom + o.time * beat);
      const gaps = ex.slice(1).map((t, i) => t - ex[i]);
      plan.current = { expected: ex, tolerance: Math.min(0.15, (gaps.length ? Math.min(...gaps) : beat) * 0.45), start: t0 + turnFrom, length: total * beat };
      setPhase("listen");
    }, `rhythm, tap it back at level ${level}, ${bpm} bpm`);
  }

  function finish() {
    const p = plan.current;
    setPhase("done");
    setNow(null);
    if (!p) return;
    const score = scoreTaps(p.expected, taps.current, p.tolerance);
    setResult({ score, expected: p.expected, taps: [...taps.current], start: p.start, length: p.length });
    try {
      setProgress(recordTapScore(progress, level, score.accuracy));
    } catch (err) {
      onError(`Couldn't save your rhythm score: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function stop() {
    engine.stop();
    setPhase("idle");
    setNow(null);
  }

  const busy = phase === "listen" || phase === "turn";
  useAutoAdvance(phase === "done", () => start(makeRhythm(level, bars)), 5000);
  useOnPracticeEnd(() => { if (busy) stop(); });
  const best = progress[level];

  return (
    <div className="fb-tap">
      <div className="fretboard-controls">
        <label>
          Bars
          <select aria-label="Bars" value={bars} onChange={(e) => setBars(parseInt(e.target.value))}>
            <option value={1}>1</option>
            <option value={2}>2</option>
          </select>
        </label>
        <label className="fb-playbar__check">
          <input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} /> Show it written out
        </label>
        {busy ? (
          <button className="btn-secondary" onClick={stop}>Stop</button>
        ) : (
          <>
            <button className="btn-primary" onClick={() => start(makeRhythm(level, bars))}>New rhythm</button>
            {rhythm && <button className="btn-secondary" onClick={() => start(rhythm)}>Try it again</button>}
          </>
        )}
        {best && <span className="fb-dim">Best at level {level}: {best.best}%</span>}
      </div>

      <p className="fb-tap-phase" role="status">
        {phase === "idle" && "Press New rhythm. You'll hear a bar of clicks, then the rhythm; after another bar of clicks it's your turn."}
        {phase === "listen" && "Listen… (say the words along with it)"}
        {phase === "turn" && "Your turn: tap Space (or the pad) with the rhythm, after the four clicks."}
        {phase === "done" && "Done. Here's how close you were."}
      </p>

      {rhythm && (showNotes || phase === "done") && <RhythmNotation figures={rhythm} now={phase === "listen" ? now : null} words={phase !== "turn"} />}
      {rhythm && !showNotes && phase !== "done" && <p className="fb-dim">Written out after you've tapped it.</p>}

      <button className={`fb-tap-pad ${phase === "turn" ? "fb-tap-pad--on" : ""}`} disabled={phase !== "turn"} onPointerDown={tap}>
        Tap
      </button>

      {result && (
        <div className="fb-tap-result" role="status">
          <p className="fb-tap-score">
            <strong>{result.score.accuracy}%</strong> · {result.score.hits.length} of {result.expected.length} notes hit
            {result.score.missed.length > 0 && ` · ${result.score.missed.length} missed`}
            {result.score.extra.length > 0 && ` · ${result.score.extra.length} extra tap${result.score.extra.length === 1 ? "" : "s"}`}
          </p>
          <p>
            {result.score.verdict === "missed" && "No taps landed on the notes. Tap with Space or the pad once it says it's your turn."}
            {result.score.verdict === "on time" && `On time: on average ${Math.abs(Math.round(result.score.meanOffsetMs))} ms from the notes.`}
            {result.score.verdict === "rushing" && `You're rushing: on average ${Math.abs(Math.round(result.score.meanOffsetMs))} ms early. Relax and wait for the beat.`}
            {result.score.verdict === "dragging" && `You're dragging: on average ${Math.round(result.score.meanOffsetMs)} ms late. Lean into the beat a little.`}
          </p>
          <TapTimeline result={result} beat={beat} />
          <p className="fb-dim">Circles are the notes (green when you hit them, red when missed); lines are your taps (red when they hit nothing).</p>
        </div>
      )}
    </div>
  );
}

function TapTimeline({ result, beat }: { result: { score: TapScore; expected: number[]; taps: number[]; start: number; length: number }; beat: number }) {
  const W = 640;
  const pad = 16;
  const span = result.length + 0.3;
  const x = (t: number) => pad + ((t - result.start + 0.15) / span) * (W - 2 * pad);
  const hitTaps = new Set(result.score.hits.map((h) => h.tap));
  const hitExp = new Set(result.score.hits.map((h) => h.expected));
  const beats = Math.round(result.length / beat);
  return (
    <svg className="fb-tap-timeline" viewBox={`0 0 ${W} 60`} role="img" aria-label="Your taps against the rhythm">
      {Array.from({ length: beats + 1 }, (_, b) => (
        <line key={b} x1={x(result.start + b * beat)} x2={x(result.start + b * beat)} y1={6} y2={54} className="fb-tap-grid" />
      ))}
      {result.expected.map((t, i) => (
        <circle key={`e${i}`} cx={x(t)} cy={20} r={5} className={hitExp.has(t) ? "fb-tap-hit" : "fb-tap-miss"} />
      ))}
      {result.taps.map((t, i) => (
        <line key={`t${i}`} x1={x(t)} x2={x(t)} y1={30} y2={52} className={hitTaps.has(t) ? "fb-tap-mark" : "fb-tap-extra"} />
      ))}
    </svg>
  );
}

// ── Read it ──────────────────────────────────────────────────────────────────

function ReadIt({ beat, bpm, level, hear }: PartProps) {
  const [options, setOptions] = useState<RhythmFigure[][]>([]);
  const [answer, setAnswer] = useState(0);
  const [chosen, setChosen] = useState<number | null>(null);
  const [score, setScore] = useState({ right: 0, asked: 0 });
  const [playing, setPlaying] = useState(false);

  function play(figs: RhythmFigure[]) {
    const from = 4 * beat;
    const total = figs.reduce((s, f) => s + f.beats, 0);
    hear(() => {
      engine.play({ events: [...countIn(beat), ...rhythmEvents(figs, beat, from, { notes: true, clicks: true, marks: "" })], length: from + total * beat, loop: false, onEnd: () => setPlaying(false) });
      setPlaying(true);
    }, `rhythm, read it at level ${level}, ${bpm} bpm`);
  }

  function next() {
    startTrainerSession();
    const opts: RhythmFigure[][] = [];
    for (let i = 0; i < 300 && opts.length < 4; i++) {
      const r = makeRhythm(level, 1);
      if (!opts.some((o) => sameRhythm(o, r))) opts.push(r);
    }
    const a = Math.floor(Math.random() * opts.length);
    setOptions(opts);
    setAnswer(a);
    setChosen(null);
    play(opts[a]);
  }

  function pick(i: number) {
    if (chosen !== null) return;
    setChosen(i);
    setScore((s) => ({ right: s.right + (i === answer ? 1 : 0), asked: s.asked + 1 }));
  }

  const answered = chosen !== null;
  useAutoAdvance(answered && !playing, next);
  useOnPracticeEnd(() => setPlaying(false));
  return (
    <div className="fb-read">
      <div className="fretboard-controls">
        <button className="btn-primary" disabled={playing} onClick={next}>{options.length === 0 ? "Start" : "Next rhythm"}</button>
        <button className="btn-secondary" disabled={options.length === 0 || playing} onClick={() => play(options[answer])}>{playing ? "Playing…" : "Hear it again"}</button>
        {score.asked > 0 && <span className="fb-read-score">{score.right} of {score.asked} right</span>}
      </div>
      {options.length > 0 && <p>Which one did you hear?</p>}
      <div className="fb-read-options">
        {options.map((o, i) => (
          <button
            key={i}
            className={`fb-read-option ${answered && i === answer ? "fb-read-option--right" : ""} ${answered && i === chosen && i !== answer ? "fb-read-option--wrong" : ""}`}
            disabled={answered}
            onClick={() => pick(i)}
          >
            <span className="fb-read-option__n">{i + 1}</span>
            <RhythmNotation figures={o} words={answered} />
          </button>
        ))}
      </div>
      {answered && (
        <p className={`fb-read-feedback ${chosen === answer ? "fb-read-feedback--right" : "fb-read-feedback--wrong"}`} role="status">
          {chosen === answer ? "Right!" : `Not quite: it was number ${answer + 1}.`} Say it: {options[answer].map((f) => f.word).join(" · ")}
        </p>
      )}
    </div>
  );
}

// ── Subdivisions ─────────────────────────────────────────────────────────────

function Subdivisions({ beat, bpm, hear }: PartProps) {
  const [planId, setPlanId] = useState("updown");
  const [barsEach, setBarsEach] = useState(2);
  const [guide, setGuide] = useState<"all" | "first" | "none">("first");
  const [steps, setSteps] = useState<string[]>(SUBDIV_PLANS[0].steps);
  const [now, setNow] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);

  const shownSteps = useMemo(() => {
    const p = SUBDIV_PLANS.find((x) => x.id === planId)!;
    return p.steps.length ? p.steps : steps;
  }, [planId, steps]);

  function start() {
    startTrainerSession();
    const p = SUBDIV_PLANS.find((x) => x.id === planId)!;
    const list = p.steps.length ? p.steps : randomSubdivisions(8);
    setSteps(list);
    const from = 4 * beat;
    const ev: SeqEvent[] = [...countIn(beat)];
    let t = from;
    list.forEach((id, i) => {
      const sd = SUBDIVISIONS.find((s) => s.id === id)!;
      ev.push({ time: t, kind: { type: "marker", code: `s:${i}` } });
      for (let b = 0; b < barsEach * 4; b++) {
        const bt = t + b * beat;
        ev.push({ time: bt, kind: { type: "click", accent: b % 4 === 0 } });
        const sound = guide === "all" || (guide === "first" && b < 4);
        if (sound) for (let k = 0; k < sd.perBeat; k++) ev.push({ time: bt + (k * beat) / sd.perBeat, kind: { type: "note", midi: RHYTHM_NOTE, string: -1, velocity: k === 0 ? 0.8 : 0.55 } });
      }
      t += barsEach * 4 * beat;
    });
    hear(() => {
      engine.play({ events: ev, length: t, loop: true, loopFrom: from, onMarker: (c) => setNow(parseInt(c.split(":")[1])) });
      setPlaying(true);
      setNow(0);
    }, `rhythm, subdivisions (${p.name.toLowerCase()}) at ${bpm} bpm`);
  }

  function stop() {
    engine.stop();
    setPlaying(false);
    setNow(null);
  }

  useOnPracticeEnd(stop);

  const cur = now !== null ? SUBDIVISIONS.find((s) => s.id === shownSteps[now]) : null;
  const nxt = now !== null ? SUBDIVISIONS.find((s) => s.id === shownSteps[(now + 1) % shownSteps.length]) : null;

  return (
    <div className="fb-subdiv">
      <div className="fretboard-controls">
        <label>
          Order
          <select aria-label="Order" value={planId} disabled={playing} onChange={(e) => setPlanId(e.target.value)}>
            {SUBDIV_PLANS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>
          Bars each
          <select aria-label="Bars each" value={barsEach} disabled={playing} onChange={(e) => setBarsEach(parseInt(e.target.value))}>
            {[1, 2, 4].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>
          Guide notes
          <select aria-label="Guide notes" value={guide} disabled={playing} onChange={(e) => setGuide(e.target.value as typeof guide)}>
            <option value="all">Play them all</option>
            <option value="first">First bar of each only</option>
            <option value="none">Click only (you play them)</option>
          </select>
        </label>
        {playing ? <button className="btn-secondary" onClick={stop}>Stop</button> : <button className="btn-primary" onClick={start}>Start</button>}
      </div>
      <p className="fb-dim">
        Keep the click as your anchor and play (or clap, or say) the subdivision. Every switch should land exactly on beat 1 of the bar. With the guide notes off after the first bar, you hold the new feel on your own.
      </p>
      {cur && (
        <div className="fb-subdiv-now" role="status">
          <div className="fb-subdiv-now__word">{cur.word}</div>
          <div>{cur.name} · {cur.perBeat} a beat · <span className="fb-dim">{cur.count}</span></div>
          {nxt && <div className="fb-subdiv-next fb-dim">Next: {nxt.name} ({nxt.word})</div>}
        </div>
      )}
      <ol className="fb-subdiv-plan">
        {shownSteps.map((id, i) => {
          const sd = SUBDIVISIONS.find((s) => s.id === id)!;
          return <li key={i} className={now === i ? "fb-subdiv-plan--now" : ""}>{sd.name} <span className="fb-dim">({sd.word})</span></li>;
        })}
      </ol>
    </div>
  );
}

// ── Strumming ────────────────────────────────────────────────────────────────

const STRUM_CHORDS: [string, number, string][] = [["G", 7, ""], ["C", 0, ""], ["D", 2, ""], ["Em", 4, "m"], ["Am", 9, "m"], ["E", 4, ""], ["A", 9, ""]];

function Strumming({ beat, bpm, hear, tuning }: PartProps & { tuning: number[] }) {
  const [id, setId] = useState("faithful");
  const [chord, setChord] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const p = STRUM_PATTERNS.find((x) => x.id === id)!;
  const counts = strumCount(p);
  const [cname, croot, csym] = STRUM_CHORDS[chord];
  const voicing = useMemo(() => {
    const list = chordVoicings(tuning, croot, CHORDS[chordIndex(csym)].tones);
    return [...list].sort((a, b) => Math.min(...voicingNotes(a).map((n) => n[1])) - Math.min(...voicingNotes(b).map((n) => n[1])))[0];
  }, [tuning, croot, csym]);

  function stop() {
    engine.stop();
    setPlaying(false);
    setNow(null);
  }

  useOnPracticeEnd(stop);

  function play() {
    if (!voicing) return;
    startTrainerSession();
    const notes = voicingNotes(voicing);
    const beatsPerBar = p.meter === "3/4" ? 3 : 4;
    const from = 4 * beat;
    const times = strokeTimes(p);
    const ev: SeqEvent[] = [...countIn(beat)];
    const bars = 2;
    for (let bar = 0; bar < bars; bar++) {
      const b0 = from + bar * beatsPerBar * beat;
      for (let b = 0; b < beatsPerBar; b++) ev.push({ time: b0 + b * beat, kind: { type: "click", accent: b === 0 } });
      p.strokes.forEach((s, k) => {
        const t = b0 + times[k] * beat;
        ev.push({ time: t, kind: { type: "marker", code: String(k) } });
        if (s === "D") notes.forEach(([st, f], j) => ev.push({ time: t + j * 0.012, kind: { type: "note", midi: tuning[st] + f, string: st, velocity: k === 0 ? 0.85 : 0.72 } }));
        if (s === "U") [...notes].reverse().slice(0, 4).forEach(([st, f], j) => ev.push({ time: t + j * 0.012, kind: { type: "note", midi: tuning[st] + f, string: st, velocity: 0.55 } }));
      });
    }
    hear(() => {
      engine.play({ events: ev, length: from + bars * beatsPerBar * beat, loop: true, loopFrom: from, onMarker: (c) => setNow(parseInt(c)) });
      setPlaying(true);
    }, `rhythm, strumming ${p.name.toLowerCase()} on ${cname} at ${bpm} bpm`);
  }

  return (
    <div className="fb-strumming">
      <div className="fb-chip-row" role="group" aria-label="Strumming pattern">
        {STRUM_PATTERNS.map((x) => (
          <button key={x.id} className={`fb-chip fb-strum-pattern ${x.id === id ? "fb-chip--on" : ""}`} aria-pressed={x.id === id} onClick={() => { if (playing) stop(); setId(x.id); }}>
            {x.name}
          </button>
        ))}
      </div>
      <div className="fretboard-controls">
        <label>
          Chord
          <select aria-label="Strum chord" value={chord} onChange={(e) => { if (playing) stop(); setChord(parseInt(e.target.value)); }}>
            {STRUM_CHORDS.map((c, i) => <option key={c[0]} value={i}>{c[0]}</option>)}
          </select>
        </label>
        {playing ? <button className="btn-secondary" onClick={stop}>Stop</button> : <button className="btn-primary" disabled={!voicing} onClick={play}>Play</button>}
      </div>
      <section className="fretboard-about">
        <h3>{p.name} <span className="fb-dim">{p.meter}{p.swing ? ", swung" : ""}</span></h3>
        <div className="fb-strum-slots" style={{ gridTemplateColumns: `repeat(${p.strokes.length}, minmax(0, 1fr))` }}>
          {p.strokes.map((s, k) => {
            const kind = s === "D" ? "down" : s === "U" ? "up" : s === "-" ? "rest" : "ghost";
            return (
              <span key={k} className={`fb-strum-slot fb-strum-slot--${kind} ${now === k ? "fb-strum-slot--now" : ""}`} title={kind === "ghost" ? "Move the hand but miss the strings" : undefined}>
                {s === "D" || s === "d" ? "↓" : s === "U" || s === "u" ? "↑" : ""}
              </span>
            );
          })}
        </div>
        <div className="fb-strum-count" style={{ gridTemplateColumns: `repeat(${p.strokes.length}, minmax(0, 1fr))` }}>
          {counts.map((c, k) => <Fragment key={k}><span>{c}</span>{k < counts.length - 1 ? " " : ""}</Fragment>)}
        </div>
        {p.word && <p className="fb-rhythm-word">{p.word}</p>}
        <p>{p.about}</p>
        <p className="fb-dim">Bright arrows are strums; faint ones are the hand moving past the strings without hitting them. Keep the hand moving down and up all the time and the pattern stays even.</p>
      </section>
    </div>
  );
}
