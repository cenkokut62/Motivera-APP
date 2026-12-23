import {
  CheckCheck,
  ClipboardList,
  FileText,
  IdCard,
  Laptop,
  ListChecks,
  type LucideIcon,
} from "lucide-react";

/** One icon per module, the same in the menu and on every page (MASTER §7). */
export const MODULE_ICONS = {
  talepler: ClipboardList,
  onaylar: CheckCheck,
  surecler: ListChecks,
  evrak: FileText,
  zimmet: Laptop,
  personel: IdCard,
} satisfies Record<string, LucideIcon>;
