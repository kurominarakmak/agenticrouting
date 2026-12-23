import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget();
const token = readFileSync(target.tokenFile, "utf8").trim();
const headers = { Authorization: "Bearer " + token };

for (const allowed of [false, true]) {
  test(
    "an explicitly " +
      (allowed ? "granted" : "denied") +
      " site permission never triggers another permission prompt",
    async ({ page, request }) => {
      const before = await (
        await request.get(target.origin + "/api/state", { headers })
      ).json();
      await request.post(target.origin + "/api/settings", {
        headers,
        data: { notifications: false },
      });
      let writes = 0;
      await page.addInitScript(
        ({ token, allowed }) => {
          sessionStorage.setItem("pawToken", token);
          const probe = window as typeof window & {
            __noticesRequested?: number;
          };
          probe.__noticesRequested = 0;
          // A browser API boundary only, not a claim about real OS notification delivery.
          Object.defineProperty(window, "Notification", {
            configurable: true,
            value: class {
              static permission = "denied";
              static async requestPermission() {
                probe.__noticesRequested!++;
                return "denied";
              }
            },
          });
          const status = Object.assign(new EventTarget(), {
            state: allowed ? "granted" : "denied",
          });
          const native = navigator.permissions.query.bind(
            navigator.permissions,
          );
          Object.defineProperty(navigator.permissions, "query", {
            configurable: true,
            value: (q: PermissionDescriptor) =>
              q.name === "notifications" ? Promise.resolve(status) : native(q),
          });
        },
        { token, allowed },
      );
      page.on("request", (r) => {
        if (
          r.method() === "POST" &&
          new URL(r.url()).pathname === "/api/settings"
        )
          writes++;
      });
      try {
        await page.goto(target.url + "#/settings");
        const control = page.getByRole("button", {
          name: "Enable browser alerts",
          exact: true,
        });
        if (allowed) {
          await expect(control).toBeEnabled({ timeout: 3000 });
          await control.click();
          await expect
            .poll(
              async () =>
                (
                  await (
                    await request.get(target.origin + "/api/state", { headers })
                  ).json()
                ).settings.notifications,
            )
            .toBe(true);
          expect(writes).toBe(1);
        } else {
          await expect(control).toBeDisabled();
          await expect(
            page.getByText(/change notification permission in this site/i),
          ).toBeVisible();
          expect(writes).toBe(0);
        }
        expect(
          await page.evaluate(
            () =>
              (window as typeof window & { __noticesRequested?: number })
                .__noticesRequested,
          ),
        ).toBe(0);
      } finally {
        await request.post(target.origin + "/api/settings", {
          headers,
          data: { notifications: before.settings.notifications },
        });
      }
    },
  );
}
