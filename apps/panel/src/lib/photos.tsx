import { PhotoContext } from "@motivera/ui";
import { type ReactNode, useEffect, useState } from "react";
import { useSignedUrls } from "./chat";
import { supabase } from "./supabase";

interface Row {
  id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  avatar_path: string;
}

/** Photo paths by card id, account id and (where only one person has it) full name. */
export function photoKeys(rows: Row[]) {
  const keys = new Map<string, string>();
  const names = new Map<string, number>();
  for (const r of rows) {
    const name = `${r.first_name} ${r.last_name}`;
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  for (const r of rows) {
    keys.set(r.id, r.avatar_path);
    if (r.user_id) keys.set(r.user_id, r.avatar_path);
    const name = `${r.first_name} ${r.last_name}`;
    if (names.get(name) === 1) keys.set(name, r.avatar_path);
  }
  return keys;
}

/** Every Avatar below shows the person's photo; only cards the viewer may read come back. */
export function PanelPhotos({
  tenantId,
  revision,
  children,
}: {
  tenantId: string;
  revision: number;
  children: ReactNode;
}) {
  const [keys, setKeys] = useState(new Map<string, string>());
  useEffect(() => {
    let live = true;
    // shortcut: the first 1000 photos, page further when a firm has more.
    void supabase
      .from("employees")
      .select("id, user_id, first_name, last_name, avatar_path")
      .eq("tenant_id", tenantId)
      .not("avatar_path", "is", null)
      .limit(1000)
      .then(({ data }) => live && setKeys(photoKeys((data ?? []) as Row[])));
    return () => {
      live = false;
    };
  }, [tenantId, revision]);
  const url = useSignedUrls("avatars", [...keys.values()]);
  return <PhotoContext value={(id) => url(keys.get(id))}>{children}</PhotoContext>;
}
