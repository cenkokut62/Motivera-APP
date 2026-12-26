import type { FilterType } from "@motivera/ui";
import { type Key, type Spec, SECTIONS, isCustom, isPersonal } from "./employee-form";

/** Fields the list shows through its own columns (name, title, department, location, manager, status). */
const OWN = new Set<string>([
  "first_name",
  "last_name",
  "title",
  "status",
  "position_id",
  "location_id",
  "manager_employee_id",
]);

/** "Listede kullanılabilir": off by default for sensitive fields (doc §6). */
export const listable = (x: Spec) => x.listable ?? !x.sensitive;

export interface ListField {
  key: Key;
  label: string;
  type: FilterType;
  /** Stored in employee_personal: loaded and offered only with employees.personal.view. */
  personal: boolean;
  spec: Spec;
}

/**
 * The card's fields that become list columns. A field added to the card (or a custom field in
 * PR 2.2b) shows up here with no list code; a sensitive one does not.
 */
export function listFields(
  canPersonal: boolean,
  sections: { fields: Spec[] }[] = SECTIONS,
): ListField[] {
  return sections
    .flatMap((s) => s.fields)
    .filter((x) => listable(x) && !OWN.has(x.key) && (canPersonal || !isPersonal(x.key)))
    .map((x) => ({
      key: x.key,
      label: x.label,
      type:
        x.kind === "country"
          ? "select"
          : x.kind === "select" || x.kind === "date" || x.kind === "number"
            ? x.kind
            : "text",
      personal: isPersonal(x.key),
      spec: x,
    }));
}

const BASE = [
  "id",
  "first_name",
  "last_name",
  "employee_no",
  "title",
  "position_id",
  "status",
  "probation_end_date",
];

/**
 * Only the catalog's columns are read: an unlisted (e.g. sensitive) field never reaches the list.
 * Custom fields come from the custom column, whose definitions are known only after the load.
 */
export function listSelect(fields: ListField[]) {
  const columns = (personal: boolean) =>
    fields.filter((f) => f.personal === personal && !isCustom(f.key)).map((f) => f.key);
  const personal = columns(true);
  return {
    employees: [...new Set([...BASE, "avatar_path", "custom", ...columns(false)])].join(", "),
    personal: personal.length ? ["employee_id", "custom", ...personal].join(", ") : null,
  };
}
