import type { HqPermissionKey } from "@motivera/shared";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { supabase } from "./supabase";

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

/** Grows when a firm changes anywhere: a colleague, another tab, the firm itself (see useFirmChanges). */
export const FirmChangesContext = createContext(0);

/** What pages about firms reload on: own changes and those of others. Other pages follow hq.revision only. */
export function useFirmRevision() {
  return useHq().revision + useContext(FirmChangesContext);
}

/** Counts the changes HQ is told about (private topic, see migration hq_bulk_firms). Used once, in HqLayout. */
export function useFirmChanges(enabled: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let joined = false;
    // One change of many firms sends many messages; the list is heavy, so it loads once after them.
    const changed = () => {
      timer ??= setTimeout(() => {
        timer = undefined;
        setCount((n) => n + 1);
      }, 1500);
    };
    const channel = supabase.channel("hq:tenants", { config: { private: true } });
    void supabase.realtime.setAuth().then(() =>
      channel.on("broadcast", { event: "changed" }, changed).subscribe((status) => {
        if (status !== "SUBSCRIBED") return;
        // Back after a lost connection: something may have been missed.
        if (joined) changed();
        joined = true;
      }),
    );
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [enabled]);
  return count;
}

/**
 * Opens a window when the address asks for it (?islem=, from the search), then takes that out of the address.
 * It only opens; the person still confirms.
 */
export function useAddressAction(name: string, open: () => void) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const asked = params.get("islem") === name;
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    if (!asked) return;
    latest.current();
    const next = new URLSearchParams(params);
    next.delete("islem");
    setParams(next, { replace: true, state });
  }, [asked]);
}
