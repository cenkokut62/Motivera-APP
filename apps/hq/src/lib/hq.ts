import type { HqPermissionKey } from "@motivera/shared";
import { createContext, useContext } from "react";

export interface HqState {
  userId: string;
  email: string;
  fullName: string;
  permissions: ReadonlySet<HqPermissionKey>;
  /** Grows after every change; pages reload their data when it changes. */
  revision: number;
  /** Reloads permissions and bumps revision. */
  refresh: () => void;
}

export const HqContext = createContext<HqState | null>(null);

/** The signed-in HQ user (only inside HqLayout). */
export function useHq() {
  const hq = useContext(HqContext);
  if (!hq) throw new Error("useHq outside HqLayout");
  return hq;
}
