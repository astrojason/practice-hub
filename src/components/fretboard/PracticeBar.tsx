import { formatDuration } from "./practiceClock";

const LIMITS = [1, 2, 5, 10, 15, 20, 30, 45, 60];

/** Start or end a practice, how long it has run, and an optional time limit. */
export function PracticeBar({ running, secs, limit, onLimit, onStart, onEnd }: { running: boolean; secs: number; limit: number; onLimit: (mins: number) => void; onStart: () => void; onEnd: () => void }) {
  return (
    <div className="fb-practice-bar" role="group" aria-label="Practice timer">
      {running ? (
        <button className="btn-secondary" onClick={onEnd}>End practice</button>
      ) : (
        <button className="btn-primary" onClick={onStart}>Start practice</button>
      )}
      <span className="fb-dim">Practised</span>
      <strong className="fb-practice-bar__time" aria-label="Practice duration">{formatDuration(secs)}</strong>
      <label title="Practice ends when the time is up. While it counts, questions move on by themselves a few seconds after each answer.">
        Time limit
        <select aria-label="Time limit" value={limit} onChange={(e) => onLimit(parseInt(e.target.value))}>
          <option value={0}>None</option>
          {LIMITS.map((m) => (
            <option key={m} value={m}>{m}m</option>
          ))}
        </select>
      </label>
      {limit > 0 && running && <span className="fb-dim">{formatDuration(Math.max(0, limit * 60 - secs))} left</span>}
    </div>
  );
}
