import { expect, test, type Locator } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget();
const token = readFileSync(target.tokenFile, "utf8").trim();
const layouts = [
  {
    name: "portrait",
    width: 390,
    height: 844,
    top: 47,
    right: 0,
    bottom: 34,
    left: 0,
  },
  {
    name: "landscape",
    width: 844,
    height: 390,
    top: 0,
    right: 47,
    bottom: 21,
    left: 47,
  },
];
for (const l of layouts) {
  test(
    "primary controls and overlays stay inside the reserved " +
      l.name +
      " screen edges",
    async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: l.width, height: l.height },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 1,
      });
      try {
        const p = await context.newPage();
        const cdp = await context.newCDPSession(p);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", {
          insets: {
            top: l.top,
            right: l.right,
            bottom: l.bottom,
            left: l.left,
            topMax: l.top,
            rightMax: l.right,
            bottomMax: l.bottom,
            leftMax: l.left,
          },
        });
        await p.addInitScript(
          (t) => sessionStorage.setItem("pawToken", t),
          token,
        );
        await p.goto(target.url);
        await expect(
          p.getByRole("button", { name: "Send message", exact: true }),
        ).toBeVisible();
        async function inSafe(control: Locator) {
          const box = await control.boundingBox();
          expect(box).not.toBeNull();
          const x = box!.x + box!.width / 2,
            y = box!.y + box!.height / 2;
          expect(x).toBeGreaterThanOrEqual(l.left);
          expect(x).toBeLessThanOrEqual(l.width - l.right);
          expect(y).toBeGreaterThanOrEqual(l.top);
          expect(y).toBeLessThanOrEqual(l.height - l.bottom);
        }
        const menu = p.getByRole("button", {
          name: "Toggle sidebar",
          exact: true,
        });
        await inSafe(menu);
        await inSafe(
          p.getByRole("button", { name: "Notifications", exact: true }),
        );
        const quick = p.getByRole("navigation", {
          name: "Quick navigation",
          exact: true,
        });
        if (await quick.isVisible()) {
          const metrics = await quick.evaluate((el) => ({
            start: parseFloat(getComputedStyle(el).marginBlockStart),
            end: parseFloat(getComputedStyle(el).marginBlockEnd),
          }));
          expect(metrics).toEqual({ start: 0, end: 0 });
          for (const a of await quick.getByRole("link").all()) await inSafe(a);
        }
        await menu.click();
        await inSafe(p.locator(".close-sidebar"));
        await p.keyboard.press("Escape");
        await p.getByLabel("Model and effort", { exact: true }).click();
        const sheet = p.getByRole("dialog", {
          name: "Model options",
          exact: true,
        });
        await inSafe(
          sheet.getByRole("button", { name: "Close dialog", exact: true }),
        );
        await p.keyboard.press("Escape");
        expect(
          await p.locator("meta[name=viewport]").getAttribute("content"),
        ).not.toMatch(/user-scalable=no|maximum-scale=1/i);
      } finally {
        await context.close();
      }
    },
  );
}
