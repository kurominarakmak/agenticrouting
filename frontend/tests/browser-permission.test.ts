import { expect, it } from "vitest";
import { reportedPermission } from "../src/browserNotifications";

it("a recorded site grant needs no new prompt; a site refusal always wins", () => {
  expect(reportedPermission("denied", "granted")).toBe("granted");
  expect(reportedPermission("granted", "denied")).toBe("denied");
  expect(reportedPermission("denied", "prompt")).toBe("denied");
});
it("no API is unavailable; sites without a permission query use the native result", () => {
  expect(reportedPermission("unavailable", "granted")).toBe("unavailable");
  expect(reportedPermission("default", undefined)).toBe("default");
  expect(reportedPermission("granted", undefined)).toBe("granted");
});
