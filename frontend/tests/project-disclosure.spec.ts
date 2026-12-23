import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
test("closed desktop scope has one actual repository selector; opening and closing never drops project inputs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  const done = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/state" && r.ok(),
  );
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.goto(target.url);
  await (await done).finished();
  await page.getByRole("button", { name: "Run task", exact: true }).click();
  const primary = page.getByRole("combobox", {
    name: "Repository",
    exact: true,
  });
  await primary.selectOption("studio");
  const panel = page.locator(".project-picker"),
    toggle = panel.locator(":scope > summary");
  await expect(panel.locator("input,textarea,select")).toHaveCount(0, {
    timeout: 1500,
  });
  await expect(page.getByLabel("Repository")).toHaveCount(1);
  await toggle.click();
  const checked = panel.getByRole("checkbox", {
    name: "zeta-repository-verification",
    exact: true,
  });
  await checked.check();
  await panel
    .getByText("Configure zeta-repository-verification", { exact: true })
    .click();
  const notes = panel.getByLabel(
    "Agent instructions for zeta-repository-verification",
    { exact: true },
  );
  await notes.fill("Only this repository");
  await page.keyboard.press("Escape");
  await expect(panel.locator("input,textarea,select")).toHaveCount(0);
  await expect(primary).toHaveValue("studio");
  await expect(toggle).toBeFocused();
  await toggle.press("Enter");
  await expect(checked).toBeChecked();
  const options = panel.getByText("Configure zeta-repository-verification", {
    exact: true,
  });
  if (!(await notes.isVisible())) await options.click();
  await expect(notes).toHaveValue("Only this repository");
  expect(writes).toEqual([]);
});
