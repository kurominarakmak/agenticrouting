import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
const headers = { Authorization: "Bearer " + token };
for (const width of [320, 390, 667]) {
  test(
    "many real project names do not bury the mobile composer and retain the actual full scope at " +
      width,
    async ({ page, request }) => {
      const snapshot = await (
        await request.get(target.origin + "/api/state", { headers })
      ).json();
      const all: string[] = snapshot.resources.repositories;
      expect(all.length).toBeGreaterThanOrEqual(8);
      const primary = all.find((n) => n === "zeta-customer-mobile-workspace")!;
      expect(primary).toBeTruthy();
      const extras = all.filter((n) => n !== primary);
      const note = "ตรวจเฉพาะข้อมูลในโปรเจกต์นี้",
        draft = "อธิบายผลทดสอบให้ทีม";
      const before = snapshot.task_total;
      const held: Record<string, unknown>[] = [];
      await page.route("**/api/chat/stream", async (route) => {
        held.push(route.request().postDataJSON());
        await route.abort();
      }); // never run these 8 jobs
      await page.addInitScript(
        (t) => sessionStorage.setItem("pawToken", t),
        token,
      );
      await page.setViewportSize({ width, height: width === 667 ? 375 : 740 });
      await page.goto(target.url);
      const field = page.getByRole("textbox", { name: "Message", exact: true }),
        run = page.getByRole("button", { name: "Run task", exact: true });
      await expect(
        page.getByRole("navigation", { name: "Workspace" }).or(run).first(),
      ).toBeAttached();
      await run.click();
      const repo = page.getByRole("combobox", {
        name: "Repository",
        exact: true,
      });
      await expect(
        repo
          .locator('option[value="' + primary + '"]')
          .or(repo.getByText(primary, { exact: true }))
          .first(),
      ).toBeAttached();
      await repo.selectOption(primary);
      await field.fill(draft);
      const context = page.getByRole("region", {
          name: "Next request context",
          exact: true,
        }),
        pick = page.locator(".project-picker > summary");
      await expect(context).toContainText(primary);
      const initial = (await context.boundingBox())!.height;
      await pick.click();
      const sheet = page.getByRole("dialog", {
        name: "Project options",
        exact: true,
      });
      for (const n of extras)
        await sheet.getByRole("checkbox", { name: n, exact: true }).check();
      const name = extras[0];
      await sheet.getByText("Configure " + name, { exact: true }).click();
      await sheet
        .getByLabel("Upstream repository for " + name, { exact: true })
        .selectOption(primary);
      await sheet
        .getByLabel("Agent instructions for " + name, { exact: true })
        .fill(note);
      await page.keyboard.press("Escape");
      await expect(sheet).toHaveCount(0);
      await expect(context).toContainText(primary);
      expect(
        (await context.boundingBox())!.height - initial,
      ).toBeLessThanOrEqual(36);
      await expect(context).toContainText(
        /7 more|\+7|8 (?:projects|repositories)/i,
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await pick.focus();
      await page.keyboard.press("Enter");
      await expect(
        sheet.getByText(primary, { exact: true }).first(),
      ).toBeVisible();
      await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(
        7,
      );
      await sheet.getByText("Configure " + name, { exact: true }).click();
      await expect(
        sheet.getByLabel("Upstream repository for " + name, { exact: true }),
      ).toHaveValue(primary);
      await expect(
        sheet.getByLabel("Agent instructions for " + name, { exact: true }),
      ).toHaveValue(note);
      await page.keyboard.press("Escape");
      await expect(field).toHaveValue(draft);
      await field.press("Control+Enter");
      await expect.poll(() => held.length).toBe(1);
      expect(held[0]).toMatchObject({
        text: draft,
        repo: primary,
        projects: [primary, ...extras],
        project_dependencies: { [name]: primary },
        project_instructions: { [name]: note },
      });
      expect(
        (
          await (
            await request.get(target.origin + "/api/state", { headers })
          ).json()
        ).task_total,
      ).toBe(before);
    },
  );
}
