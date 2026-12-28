import { t } from "@motivera/ui/i18n";
import { toast } from "@motivera/ui";
import { dateLocale } from "@motivera/ui/i18n";

export const STAGE = {
  goals: t("Hedef belirleme"),
  review: t("Değerlendirme"),
  calibration: t("Kalibrasyon"),
  shared: t("Paylaşım"),
} as const;
export type Stage = keyof typeof STAGE;
export type Role = "self" | "manager" | "peer" | "hr";

export interface Period {
  id: string;
  name: string;
  stage: Stage;
  goal_weight: number;
  goals_due: string | null;
  review_due: string | null;
  calibration_due: string | null;
  use_peers: boolean;
  use_calibration: boolean;
}
export interface Person {
  employee_id: string;
  full_name: string;
  role: Role;
  done: boolean;
  score: number | null;
}
export interface Row {
  employee_id: string;
  full_name: string;
  job: string | null;
  team: string | null;
  manager_id: string | null;
  manager_name: string | null;
  goals: number;
  exempt: boolean;
  self_done: boolean;
  self_score: number | null;
  manager_done: boolean;
  manager_score: number | null;
  peers_total: number;
  peers_done: number;
  peer_score: number | null;
  raw_score: number | null;
  calibrated_score: number | null;
  calibration_reason: string | null;
  stale: boolean;
  acknowledged_on: string | null;
  planned: boolean;
}
export interface Item {
  id: string;
  weight: number;
  title?: string;
  name?: string;
}
export interface Review {
  scores: Record<string, number>;
  comment: string | null;
}
export interface View {
  goals: Item[];
  competencies: Item[];
  mine: Review | null;
  self: Review | null;
  manager: Review | null;
  peers: {
    count: number;
    scores: Record<string, number> | null;
    comments: string[] | null;
    names: string[] | null;
  } | null;
  peer_ids: string[] | null;
  score: number | null;
  calibration_reason: string | null;
  exempt: boolean;
  manager_name: string | null;
  acknowledged_on: string | null;
  plan: string[] | null;
  history: { name: string; score: number }[];
}
export interface Colleague {
  id: string;
  first_name: string;
  last_name: string;
}

export const fail = (error: { code?: string; message: string }) =>
  toast.error(error.code === "22023" ? error.message : t("Kaydedilemedi. Tekrar deneyin."));

export const score = (n: number) =>
  Number(n).toLocaleString(dateLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const day = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" });
/** Person and manager disagree enough to talk about it. */
export const gap = (r: Row) =>
  r.self_score !== null &&
  r.manager_score !== null &&
  Math.abs(r.self_score - r.manager_score) >= 1.5;
