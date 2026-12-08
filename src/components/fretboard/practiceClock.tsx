import { createContext, useContext, useEffect, useRef } from "react";

/** What the drills need to know about the practice clock. */
export interface PracticeClock {
  /** A time limit is set and counting down: questions move on by themselves. */
  autoAdvance: boolean;
  /** Goes up each time the practice is ended, so anything looping can reset itself. */
  ends: number;
}

export const PracticeClockContext = createContext<PracticeClock>({ autoAdvance: false, ends: 0 });

/** Under a time limit, move to the next question a moment after `ready` (answered, nothing playing). */
export function useAutoAdvance(ready: boolean, next: () => void, delayMs = 3000) {
  const { autoAdvance } = useContext(PracticeClockContext);
  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    if (!ready || !autoAdvance) return;
    const id = window.setTimeout(() => nextRef.current(), delayMs);
    return () => window.clearTimeout(id);
  }, [ready, autoAdvance, delayMs]);
}

/** Run `stop` when the practice is ended (Stop, or the time limit). */
export function useOnPracticeEnd(stop: () => void) {
  const { ends } = useContext(PracticeClockContext);
  const seen = useRef(ends);
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    if (seen.current === ends) return;
    seen.current = ends;
    stopRef.current();
  }, [ends]);
}

/** 1h 2m 3s, 5m 0s or 12s. */
export function formatDuration(totalSecs: number): string {
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;
  return h ? `${h}h ${m}m ${s}s` : m ? `${m}m ${s}s` : `${s}s`;
}
