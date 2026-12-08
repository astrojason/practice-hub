import { useEffect, useRef } from "react";

/** A confirmation at the bottom right that can be dismissed and goes by itself. */
export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    const id = window.setTimeout(() => dismiss.current(), 3000);
    return () => window.clearTimeout(id);
  }, [message]);
  return (
    <div className="fb-toast" role="status">
      {message}
      <button className="btn-ghost" aria-label="Dismiss" onClick={onDismiss}>✕</button>
    </div>
  );
}
