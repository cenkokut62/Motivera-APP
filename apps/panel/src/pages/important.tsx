import { Switch, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

export type MarkModule = "documents" | "policies" | "discipline" | "assets" | "advances";

/** The firm's label when this module may be marked, otherwise nothing. */
export async function moduleLabel(
  tenantId: string,
  module: MarkModule,
): Promise<string | undefined> {
  const { data, error } = await supabase
    .from("tenant_document_styles")
    .select("important, important_label, important_modules")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (error) throw error;
  return data?.important && data.important_modules.includes(module)
    ? data.important_label
    : undefined;
}

/** What to print on the paper of these records; nothing when none of them is marked. */
export async function importantLabel(
  tenantId: string,
  module: MarkModule,
  ids: string[],
): Promise<string | undefined> {
  const label = await moduleLabel(tenantId, module);
  if (!label) return;
  const { data, error } = await supabase
    .from("document_marks")
    .select("record_id")
    .eq("module", module)
    .in("record_id", ids);
  // A marked paper must not print without its label because a read failed.
  if (error) throw error;
  return data?.length ? label : undefined;
}

export async function setImportant(module: MarkModule, recordId: string, on: boolean) {
  const { error } = await supabase.rpc("set_document_mark", {
    p_module: module,
    p_record_id: recordId,
    p_on: on,
  });
  if (error) toast.error(t("Kaydedilemedi, tekrar deneyin"));
  return !error;
}

/**
 * "Important document" switch of one record; absent when the firm has not turned it on for the module.
 * Without `recordId` the record does not exist yet and the caller keeps the choice.
 */
export function ImportantSwitch({
  module,
  recordId,
  value,
  onChange,
  disabled,
  stored,
}: {
  module: MarkModule;
  recordId?: string | undefined;
  value?: boolean;
  onChange?: (on: boolean) => void;
  disabled?: boolean;
  /** The file is the user's own PDF: it gets no printed label. */
  stored?: boolean;
}) {
  const { tenantId } = usePanel();
  const [label, setLabel] = useState<string>();
  const [marked, setMarked] = useState(false);

  useEffect(() => {
    let live = true;
    setLabel(undefined);
    setMarked(false);
    moduleLabel(tenantId, module).then(
      async (found) => {
        if (!found || !live) return;
        const mark = recordId && (await importantLabel(tenantId, module, [recordId]));
        if (!live) return;
        setLabel(found);
        setMarked(!!mark);
        // The caller must know the current choice before it may write it back.
        if (recordId) onChange?.(!!mark);
      },
      () => {},
    );
    return () => {
      live = false;
    };
    // `onChange` only seeds the caller's state.
  }, [tenantId, module, recordId]);

  if (!label) return null;
  return (
    <label className="flex items-center gap-3 text-sm">
      <Switch
        checked={value ?? marked}
        disabled={disabled}
        onCheckedChange={async (on) => {
          if (onChange) return onChange(on);
          setMarked(on);
          if (recordId && !(await setImportant(module, recordId, on))) setMarked(!on);
        }}
      />
      {stored
        ? t("Önemli evrak: çalışana “{x}” etiketiyle gösterilir; yüklediğiniz PDF’e basılmaz", {
            x: label,
          })
        : t("Önemli evrak: sayfalara “{x}” etiketi basılır", { x: label })}
    </label>
  );
}
