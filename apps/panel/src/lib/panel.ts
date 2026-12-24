import { type FeatureKey, type PermissionKey, permissionFeature } from "@motivera/shared";
import { createContext, useContext, useEffect, useRef } from "react";
import { supabase } from "./supabase";

export interface PanelState {
  slug: string;
  tenantId: string;
  tenantName: string;
  /** Locked or anonymization_ready tenant (doc §14.3): only the owner gets in, with no permissions. */
  locked: boolean;
  /** Set while the tenant is on trial. */
  trialEndsAt: string | null;
  /** Firma Sahibi: billing is theirs. */
  isOwner: boolean;
  userId: string;
  email: string;
  fullName: string;
  permissions: ReadonlySet<PermissionKey>;
  /** What the firm's package contains; everything without a subscription. */
  features: ReadonlySet<FeatureKey>;
  /** Grows on every access change in the tenant; pages reload their data when it changes. */
  revision: number;
  /** Reloads permissions and bumps revision; call after a change, in case the broadcast is late. */
  refresh: () => void;
}

/** The permission belongs to a module the firm's package lacks: nobody can use it, but roles keep it. */
export function closedByPackage(panel: PanelState, key: PermissionKey) {
  const feature = permissionFeature(key);
  return feature !== undefined && !panel.features.has(feature);
}

/**
 * May hand out a role with this key. A key closed by the package cannot be checked here; the database still asks
 * whether the person's own role has it.
 */
export const mayGrant = (panel: PanelState, key: PermissionKey) =>
  panel.permissions.has(key) || closedByPackage(panel, key);

export const PanelContext = createContext<PanelState | null>(null);

/** The signed-in panel (only inside PanelLayout). */
export function usePanel() {
  const panel = useContext(PanelContext);
  if (!panel) throw new Error("usePanel outside PanelLayout");
  return panel;
}

/** Motivera announced something to this firm (see useSystemNews). */
export const NEWS_CHANGED = "motivera:news";

/**
 * Calls onChange when members, roles or grants of the tenant change (private broadcast topic,
 * see migration panel_members). Changes made in another tab or by a colleague show up at once.
 * Subscribe once per tenant (PanelLayout); pages follow PanelState.revision.
 */
export function useAccessChanges(tenantId: string | undefined, onChange: () => void) {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!tenantId) return;
    const channel = supabase.channel(`tenant:${tenantId}:access`, { config: { private: true } });
    void supabase.realtime.setAuth().then(() =>
      channel
        .on("broadcast", { event: "changed" }, ({ payload }) => {
          // An announcement changes no access: reloading the pages could drop what somebody is typing.
          if (payload?.table === "system_announcements")
            window.dispatchEvent(new Event(NEWS_CHANGED));
          else latest.current();
        })
        .subscribe(),
    );
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [tenantId]);
}
