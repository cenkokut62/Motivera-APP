import { expect, it } from "vitest";
import { deviceName } from "./device-name";

it("names the sign-ins seen live", () => {
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
  expect(deviceName(mac)).toEqual({ name: "Chrome, Mac", phone: false });
  expect(deviceName("okhttp/4.9.2")).toEqual({ name: "Motivera mobil, Android", phone: true });
  expect(deviceName("Motivera/1 CFNetwork/3896.300 Darwin/27.0.0").name).toBe(
    "Motivera mobil, iPhone",
  );
  expect(deviceName("Mozilla/5.0 (iPhone) Version/19 Safari/604.1")).toEqual({
    name: "Safari, iPhone",
    phone: true,
  });
  // A sign-in our server opened and nobody refreshed yet.
  expect(deviceName("node").name).toBe("Bilinmeyen cihaz");
  expect(deviceName(null).name).toBe("Bilinmeyen cihaz");
});
