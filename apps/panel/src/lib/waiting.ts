import { usePolled } from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import type { PanelState } from "./panel";
import { supabase } from "./supabase";

interface Waiting {
  tenantId: string;
  /** Absent for a person without a card in this firm. */
  approvals?: number;
  flow_tasks?: number;
  tasks?: number;
  documents?: number;
  assets?: number;
  iban?: number;
  /** Open tasks from the chat. */
  chat?: number;
}

const CHANGED = "motivera:waiting";
/** Call after the person finished something that waited for them: the menu counts again at once. */
export const waitingChanged = () => void window.dispatchEvent(new Event(CHANGED));

/** Reloads a list when something may have changed what waits: a new notification, or the person's own action. */
export function useWaitingChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(CHANGED, reload);
    return () => window.removeEventListener(CHANGED, reload);
  }, [reload]);
}

/** What waits for the person, by page. Empty until loaded and when the server does not answer. */
export function useWaiting(
  panel: PanelState,
  enabled: boolean,
): Record<string, number | undefined> {
  const { tenantId } = panel;
  const [asked, ask] = useState(0);
  useEffect(() => {
    const again = () => ask((n) => n + 1);
    window.addEventListener(CHANGED, again);
    return () => window.removeEventListener(CHANGED, again);
  }, []);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_waiting", { p_tenant_id: tenantId });
    const iban = panel.permissions.has("employees.payroll.edit")
      ? ((await supabase.rpc("iban_requests", { p_tenant_id: tenantId })).data?.length ?? 0)
      : 0;
    const chat = panel.features.has("chat")
      ? ((await supabase.rpc("chat_my_tasks", { p_tenant_id: tenantId })).data?.length ?? 0)
      : 0;
    return { data: { ...data, tenantId, iban, chat }, error };
    // asked: a new function makes usePolled load again.
  }, [tenantId, asked, panel.permissions, panel.features]);
  const { data } = usePolled<Waiting>(enabled ? load : null);
  // After a switch to another firm the old counts stay until the new ones arrive.
  if (!enabled || data?.tenantId !== tenantId) return {};
  return {
    onaylar:
      data.approvals === undefined
        ? undefined
        : data.approvals + (data.flow_tasks ?? 0) + (data.iban ?? 0) + (data.chat ?? 0),
    surecler: data.tasks,
    evrak: data.documents,
    zimmet: data.assets,
  };
}
