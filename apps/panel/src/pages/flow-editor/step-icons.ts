import type { AnimatedIcon } from "@motivera/ui";
import {
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCheck,
  CircleCheck,
  CircleUserRound,
  CircleX,
  ClipboardList,
  CreditCard,
  FileText,
  Flag,
  Gavel,
  Hourglass,
  List,
  Paperclip,
  Send,
  ShieldCheck,
  Umbrella,
  UserRound,
  Wallet,
} from "@motivera/ui/icons";
import {
  Calculator,
  Hash,
  ListChecks,
  MessageCircleQuestion,
  Split,
  SquareCheck,
  Type,
  UserPen,
  Workflow,
} from "lucide-react";
import type { FlowNode, NodeType } from "./flow-model";
import type { FormFieldDef } from "./form-model";

const STEP: Record<NodeType, AnimatedIcon> = {
  approval: CheckCheck,
  task: ListChecks,
  ask: MessageCircleQuestion,
  update: UserPen,
  subflow: Workflow,
  webhook: Send,
  document: FileText,
  rules: ShieldCheck,
  condition: Split,
  wait: Hourglass,
  read: List,
  compute: Calculator,
  notify: BellRing,
  end: Flag,
};
export const SOURCE_ICON: Record<string, AnimatedIcon> = {
  employee: CircleUserRound,
  salary: Wallet,
  discipline: Gavel,
  runs: ClipboardList,
  leave: Umbrella,
  expense: CreditCard,
  advance: Wallet,
  custom: List,
};
const END: Record<string, AnimatedIcon> = { approved: CircleCheck, rejected: CircleX };

/** One icon per kind of step, the same in the menu, on the canvas and in the panel (MASTER §7). */
export function stepIcon(node: Pick<FlowNode, "type"> & Partial<FlowNode>): AnimatedIcon {
  return (
    (node.type === "read" && SOURCE_ICON[String(node.source)]) ||
    (node.type === "end" && END[String(node.outcome)]) ||
    STEP[node.type]
  );
}

export const FIELD_ICON: Record<FormFieldDef["type"], AnimatedIcon> = {
  text: Type,
  number: Hash,
  money: Wallet,
  date: CalendarDays,
  date_range: CalendarClock,
  list: List,
  person: UserRound,
  file: Paperclip,
  expense_lines: CreditCard,
  consent: SquareCheck,
};
