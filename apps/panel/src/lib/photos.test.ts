import { expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: {} }));
const { photoKeys } = await import("./photos");

it("finds a photo by card, account or unshared name", () => {
  const row = (id: string, user: string | null, first: string) => ({
    id,
    user_id: user,
    first_name: first,
    last_name: "Kaya",
    avatar_path: `t/${id}.webp`,
  });
  const keys = photoKeys([row("1", "u1", "Elif"), row("2", null, "Ali"), row("3", null, "Ali")]);
  expect(keys.get("u1")).toBe("t/1.webp");
  expect(keys.get("Elif Kaya")).toBe("t/1.webp");
  expect(keys.get("3")).toBe("t/3.webp");
  expect(keys.has("Ali Kaya")).toBe(false);
});
