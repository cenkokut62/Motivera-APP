import { useCallback, useEffect, useReducer, useRef, useState, type SetStateAction } from "react";

export interface History<T> {
  past: T[];
  now: T;
  future: T[];
}

export type Step<T> =
  | { type: "set"; next: SetStateAction<T>; merge: boolean }
  | { type: "undo" | "redo" | "reset"; to?: T };

const KEPT = 100;

/** `merge` folds a change into the one before it, so typing a word is one step back. */
export function historyStep<T>(h: History<T>, a: Step<T>): History<T> {
  if (a.type === "reset") return { past: [], now: a.to as T, future: [] };
  if (a.type === "set") {
    const now = typeof a.next === "function" ? (a.next as (v: T) => T)(h.now) : a.next;
    if (now === h.now) return h;
    const past = a.merge && h.past.length ? h.past : [...h.past, h.now].slice(-KEPT);
    return { past, now, future: [] };
  }
  if (a.type === "undo") {
    if (!h.past.length) return h;
    return { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] };
  }
  if (!h.future.length) return h;
  return { past: [...h.past, h.now], now: h.future[0]!, future: h.future.slice(1) };
}

/** useState with Ctrl+Z / Ctrl+Y. */
export function useHistory<T>(initial: T) {
  const [h, dispatch] = useReducer(historyStep<T>, { past: [], now: initial, future: [] });
  const last = useRef(0);
  /** Counts undos and redos, so fields that keep their own copy of a value can start over. */
  const [rev, setRev] = useState(0);
  const set = useCallback((next: SetStateAction<T>) => {
    const at = Date.now();
    dispatch({ type: "set", next, merge: at - last.current < 600 });
    last.current = at;
  }, []);
  const go = useCallback((type: "undo" | "redo") => {
    last.current = 0;
    setRev((n) => n + 1);
    dispatch({ type });
  }, []);
  const reset = useCallback((to: T) => dispatch({ type: "reset", to }), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // A field being typed in, or an open dialog, keeps its own undo.
      if (
        (e.target as Element).closest?.(
          "input,textarea,[contenteditable],[role=dialog],[role=alertdialog]",
        )
      )
        return;
      const k = e.key.toLowerCase();
      if (k !== "z" && k !== "y") return;
      e.preventDefault();
      go(k === "y" || e.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [go]);
  return {
    value: h.now,
    rev,
    set,
    reset,
    undo: () => go("undo"),
    redo: () => go("redo"),
    canUndo: h.past.length > 0,
    canRedo: h.future.length > 0,
  };
}
