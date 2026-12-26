// The wizard's pure parts: which steps a firm sees and the small sums behind the drawings.
import type { FeatureKey, PermissionKey } from "@motivera/shared";
import { type WeekForm, formToWeek, weekToForm } from "./calendar-week";

export type StepKey = "firm" | "org" | "calendar" | "team" | "legal" | "flow";

const NEEDS: { key: StepKey; permission: PermissionKey; feature?: FeatureKey }[] = [
  { key: "firm", permission: "settings.edit" },
  { key: "org", permission: "org.edit" },
  { key: "calendar", permission: "calendars.manage", feature: "leave" },
  { key: "team", permission: "employees.create" },
  { key: "legal", permission: "settings.edit" },
  { key: "flow", permission: "flows.manage", feature: "flows" },
];

export const visibleSteps = (
  permissions: ReadonlySet<PermissionKey>,
  features: ReadonlySet<FeatureKey>,
) =>
  NEEDS.filter((s) => permissions.has(s.permission) && (!s.feature || features.has(s.feature))).map(
    (s) => s.key,
  );

export const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("tr-TR") === b.trim().toLocaleLowerCase("tr-TR");

export const hours = (time: string) =>
  Number(time.slice(0, 2)) + Number(time.slice(3, 5)) / 60 || 0;

export const weeklyHours = (form: WeekForm) =>
  Object.values(formToWeek(form))
    .flat()
    .reduce((sum, [from, to]) => sum + Math.max(0, hours(to) - hours(from)), 0);

/** Monday to Friday, 09:00–18:00 with an hour for lunch; the owner changes what differs. */
export const newWeek = (): WeekForm => ({
  ...weekToForm(
    Object.fromEntries(["1", "2", "3", "4", "5"].map((d) => [d, [["09:00", "18:00"]]])) as never,
  ),
  breakFrom: "12:00",
  breakTo: "13:00",
});

/** Where the menu keeps "not now" for this firm on this device. */
export const dismissedKey = (tenantId: string) => `motivera:wizard:${tenantId}`;

/** A firm where nothing of the setup is done yet: the wizard opens by itself. */
export const isFresh = (steps: { key: string; done: boolean }[]) =>
  !steps.some(
    (s) => s.done && ["hire_date", "calendar", "employees", "legal_texts", "flows"].includes(s.key),
  );

/** "[… varsa burada belirtin.]" asks for nothing when there is nothing to add. */
export const optional = (field: string) => field.includes("varsa");

export const dropOptional = (text: string) => text.replace(/ ?\[[^\]\n]*varsa[^\]\n]*\]/g, "");
