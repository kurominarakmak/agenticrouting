import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
const file = (name: string, buffer: Buffer) => ({
  name,
  mimeType: "text/plain",
  buffer,
});
for (const width of [320, 390, 1440]) {
  test(
    "choosing an empty or oversized token file clears earlier input with a usable local recovery at " +
      width,
    async ({ page }) => {
      await page.setViewportSize({ width, height: 820 });
      const authReads: string[] = [];
      page.on("request", (r) => {
        if (new URL(r.url()).pathname === "/api/state")
          authReads.push(r.method());
      });
      await page.addInitScript(() => {
        const f = File.prototype.text;
        const win = window as typeof window & { localReads: number[] };
        win.localReads = [];
        File.prototype.text = function () {
          win.localReads.push(this.size);
          return f.call(this);
        };
      });
      await page.goto(target.url);
      const dialog = page.getByRole("dialog", { name: "Connect to Syntropic" }),
        entry = dialog.getByLabel("Service token", { exact: true }),
        chooser = dialog.getByLabel("Choose local token file", { exact: true }),
        submit = dialog.getByRole("button", {
          name: "Connect workspace",
          exact: true,
        });
      await expect(entry).toHaveAttribute("type", "password");
      for (const [name, buffer] of [
        ["too-large.txt", Buffer.alloc(1000, 120)],
        ["empty.txt", Buffer.alloc(0)],
        ["blank.txt", Buffer.from(" \t\n")],
      ] as const) {
        await chooser.setInputFiles(
          file("temporary-valid.txt", Buffer.from(token.padEnd(999, " "))),
        );
        await expect(submit).toBeEnabled();
        await chooser.setInputFiles(file(name, buffer));
        // Compare only length: even failing fixture diagnostics must not reveal a token.
        await expect
          .poll(async () => (await entry.inputValue()).length, {
            timeout: 1800,
          })
          .toBe(0);
        await expect(submit).toBeDisabled();
        await expect(dialog.getByRole("status")).toContainText(
          /state\/token.*paste|paste.*state\/token/i,
          { timeout: 1800 },
        );
        await expect(dialog.getByRole("status")).toBeInViewport();
      }
      expect(authReads).toEqual([]);
      expect(
        await page.evaluate(
          () => (window as typeof window & { localReads: number[] }).localReads,
        ),
      ).not.toContain(1000);
      await chooser.setInputFiles(
        file("temporary-valid.txt", Buffer.from(token.padEnd(999, " "))),
      );
      await expect(submit).toBeEnabled();
      await submit.click();
      await expect(
        page.getByRole("textbox", { name: "Message", exact: true }),
      ).toBeVisible();
      expect(authReads.length).toBeGreaterThan(0);
    },
  );
}
test("a stale asynchronous file read never replaces a newer pasted token or connects automatically", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const f = File.prototype.text;
    const win = window as typeof window & {
      finishLocalRead?: () => void;
      localPending?: boolean;
    };
    File.prototype.text = async function () {
      if (this.name === "delayed-local.txt") {
        win.localPending = true;
        await new Promise<void>((resolve) => (win.finishLocalRead = resolve));
      }
      return f.call(this);
    };
  });
  const calls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/")) calls.push(r.method());
  });
  await page.goto(target.url);
  const form = page.getByRole("dialog", { name: "Connect to Syntropic" }),
    chooser = form.getByLabel("Choose local token file", { exact: true }),
    entry = form.getByLabel("Service token", { exact: true });
  await chooser.setInputFiles(
    file("delayed-local.txt", Buffer.from("older-synthetic-value")),
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as typeof window & { localPending: boolean }).localPending,
      ),
    )
    .toBe(true);
  await entry.fill("newer-synthetic-paste");
  await page.evaluate(() =>
    (
      window as typeof window & { finishLocalRead: () => void }
    ).finishLocalRead(),
  );
  await page.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  await expect(entry).toHaveValue("newer-synthetic-paste");
  expect(calls).toEqual([]);
});
