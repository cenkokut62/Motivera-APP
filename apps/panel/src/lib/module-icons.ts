import {
  CheckCheck,
  CircleUserRound,
  ClipboardList,
  FileText,
  SquareKanban,
  Tag,
  Wallet,
} from "@motivera/ui/icons";
import type { AnimatedIcon } from "@motivera/ui";

/** One icon per module, the same in the menu and on every page (MASTER §7). */
export const MODULE_ICONS = {
  talepler: ClipboardList,
  onaylar: CheckCheck,
  surecler: SquareKanban,
  evrak: FileText,
  zimmet: Tag,
  avanslar: Wallet,
  personel: CircleUserRound,
} satisfies Record<string, AnimatedIcon>;
