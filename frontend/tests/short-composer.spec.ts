import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
for (const [width, height] of [
  [667, 375],
  [320, 320],
]) {
  test(`one pointer click chooses the intended composer mode in a short ${width}×${height} viewport`, async ({
    page,
  }) => {
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST") writes.push(new URL(r.url()).pathname);
    });
    await page.addInitScript(
      (t) => sessionStorage.setItem("pawToken", t),
      token,
    );
    await page.setViewportSize({ width, height });
    const read = page.waitForResponse(
      (r) => new URL(r.url()).pathname === "/api/state" && r.ok(),
    );
    await page.goto(target.url);
    await (await read).finished();
    const intent = page.getByRole("group", {
      name: "Message intent",
      exact: true,
    });
    const run = intent.getByRole("button", { name: "Run task", exact: true }),
      ask = intent.getByRole("button", { name: "Ask", exact: true });
    await expect(ask).toHaveAttribute("aria-pressed", "true");
    await run.click();
    await expect(run).toHaveAttribute("aria-pressed", "true", {
      timeout: 2500,
    });
    const prompt = page.getByRole("textbox", { name: "Message", exact: true });
    await prompt.fill("ยังไม่ส่ง");
    await ask.click();
    await expect(ask).toHaveAttribute("aria-pressed", "true", {
      timeout: 2500,
    });
    await expect(prompt).toHaveValue("ยังไม่ส่ง");
    await expect(
      page.getByRole("button", { name: "Send message", exact: true }),
    ).toBeEnabled();
    expect(writes).toEqual([]);
  });
}
