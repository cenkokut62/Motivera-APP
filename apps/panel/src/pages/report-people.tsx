import { Avatar } from "@motivera/ui";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";

/** A person with their picture; the name opens the card for those who may see cards. */
export function Person({ name, id, size = 28 }: { name: string; id?: string; size?: number }) {
  const panel = usePanel();
  const inner = (
    <>
      <Avatar name={name} id={id ?? name} size={size} />
      <span className="whitespace-nowrap">{name}</span>
    </>
  );
  return id && panel.permissions.has("employees.view") ? (
    <Link
      to={`/${panel.slug}/personel/${id}`}
      className="flex items-center gap-2 hover:text-primary hover:underline"
    >
      {inner}
    </Link>
  ) : (
    <span className="flex items-center gap-2">{inner}</span>
  );
}
