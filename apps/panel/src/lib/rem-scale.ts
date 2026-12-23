import { useSyncExternalStore } from "react";

const subscribe = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};
const scale = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;

/** The root font size grows on large screens (tokens.css): a canvas laid out in px must grow with its cards. */
export const useRemScale = () => useSyncExternalStore(subscribe, scale);
