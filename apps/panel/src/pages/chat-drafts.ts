import { useSyncExternalStore } from "react";

/** Text written but not sent, by conversation (or conversation:thread), while the panel stays open. */
const drafts = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;

export const draftOf = (key: string) => drafts.get(key);

export function setDraft(key: string, value: string) {
  if ((drafts.get(key) ?? "") === value) return;
  if (value) drafts.set(key, value);
  else drafts.delete(key);
  version++;
  listeners.forEach((l) => l());
}

/** Re-renders the list when a draft changes. */
export function useDrafts() {
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => version,
  );
  return draftOf;
}
