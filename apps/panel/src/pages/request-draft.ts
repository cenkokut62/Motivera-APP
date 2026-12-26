import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { type FormField, cleanValues, isVisible } from "./request-form";

type Values = Record<string, unknown>;

export interface Draft {
  id: string;
  flow_id: string;
  input: Values;
  updated_at: string;
}

/** What a draft keeps: the form as typed, without files and consents, which are given again. */
export function draftValues(fields: FormField[], values: Values): Values {
  const out: Values = {};
  for (const f of fields) {
    const v = values[f.key];
    if (v === undefined || v === "" || f.type === "file" || f.type === "consent") continue;
    out[f.key] =
      f.type === "expense_lines" && Array.isArray(v)
        ? v.map((line) => ({ ...(line as Values), file: undefined }))
        : v;
  }
  return out;
}

/** True when every visible required field has something in it; only then are the rules worth asking. */
export function isFilled(fields: FormField[], values: Values): boolean {
  return fields.every((f) => {
    if (!f.required || !isVisible(f, values)) return true;
    const v = values[f.key];
    if (f.type === "date_range") {
      const r = v as { from?: string; to?: string } | undefined;
      return !!r?.from && !!r.to;
    }
    if (f.type === "expense_lines") return Array.isArray(v) && v.length > 0;
    return v !== undefined && v !== "" && v !== false;
  });
}

/**
 * Saves the form a moment after each change, and once more when the window closes. `stop` ends saving and
 * gives the draft's id, so that a sent request leaves no draft behind.
 */
export function useDraft(
  target: { tenantId: string; userId: string; flowId: string; fields: FormField[] },
  values: Values,
  draftId: string | undefined,
) {
  const first = useRef(values);
  const latest = useRef(values);
  latest.current = values;
  const id = useRef(draftId);
  const queue = useRef(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopped = useRef(false);
  const [saved, setSaved] = useState(false);
  const { tenantId, userId, flowId, fields } = target;

  const save = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    // One after another, so that two quick saves never make two drafts.
    queue.current = queue.current.then(async () => {
      const input = draftValues(fields, latest.current) as never;
      if (id.current) {
        const { error } = await supabase
          .from("request_drafts")
          .update({ input, updated_at: new Date().toISOString() })
          .eq("id", id.current);
        if (!error) setSaved(true);
        return;
      }
      const { data: me } = await supabase
        .from("employees")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("user_id", userId)
        .single();
      if (!me) return;
      const { data } = await supabase
        .from("request_drafts")
        .insert({ tenant_id: tenantId, employee_id: me.id, flow_id: flowId, input })
        .select("id")
        .single();
      if (data) {
        id.current = data.id;
        setSaved(true);
      }
    });
  }, [tenantId, userId, flowId, fields]);

  useEffect(() => {
    // An untouched form is not a draft.
    if (values === first.current || stopped.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 1000);
  }, [values, save]);

  useEffect(
    () => () => {
      if (timer.current && !stopped.current) save();
    },
    [save],
  );

  const stop = useCallback(async () => {
    stopped.current = true;
    clearTimeout(timer.current);
    timer.current = undefined;
    await queue.current;
    return id.current;
  }, []);
  /** After a refused send the form is saved again as it changes. */
  const resume = useCallback(() => {
    stopped.current = false;
    if (latest.current !== first.current) save();
  }, [save]);

  /** Saves what is waiting; resolves when every save has reached the server. */
  const flush = useCallback(() => {
    if (timer.current && !stopped.current) save();
    return queue.current;
  }, [save]);

  return { saved, stop, resume, flush };
}

export interface Check {
  rules: { label: string; ok: boolean }[];
  approvers: string[];
}

/** Asks the server how the rules see the form as it stands; nothing is sent. */
export function useCheck(tenantId: string, flowId: string, fields: FormField[], values: Values) {
  const [answer, setAnswer] = useState<{ for: string; check: Check | null }>();
  const input = isFilled(fields, values) ? JSON.stringify(cleanValues(fields, values)) : undefined;
  useEffect(() => {
    if (input === undefined) return;
    let stale = false;
    const wait = setTimeout(() => {
      supabase
        .rpc("check_request", {
          p_tenant_id: tenantId,
          p_flow_id: flowId,
          p_input: JSON.parse(input) as never,
        })
        .then(({ data }) => {
          if (!stale) setAnswer({ for: input, check: data as unknown as Check | null });
        });
    }, 600);
    return () => {
      stale = true;
      clearTimeout(wait);
    };
  }, [tenantId, flowId, input]);
  // An answer about an earlier form is not shown for this one.
  return answer && answer.for === input ? answer.check : null;
}
