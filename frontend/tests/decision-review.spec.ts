import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
for (const width of [320, 390]) {
  test(
    "verified summary and real patch affordance precede the first-screen owner decision at " +
      width,
    async ({ page, request }) => {
      const state = await (
        await request.get(target.origin + "/api/state", {
          headers: { Authorization: "Bearer " + token },
        })
      ).json();
      const task = state.tasks.find(
        (t: { status: string; delivery?: { patch_available: boolean } }) =>
          t.status === "review" && t.delivery?.patch_available,
      );
      expect(task).toBeTruthy();
      const patch = await (
        await request.get(target.origin + "/api/artifact", {
          params: { path: task.delivery.patch_path },
          headers: { Authorization: "Bearer " + token },
        })
      ).text();
      const checks = patch.split(/\r?\n/);
      const plus = checks.filter(
        (row) => row.charAt(0) === "+" && !row.startsWith("+++ "),
      ).length;
      const minus = checks.filter(
        (row) => row.charAt(0) === "-" && !row.startsWith("--- "),
      ).length;
      const files = task.delivery.changed_files.length;
      const height = width === 320 ? 740 : 844;
      await page.setViewportSize({ width, height });
      await page.addInitScript(
        (t) => sessionStorage.setItem("pawToken", t),
        token,
      );
      const writes: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST") writes.push(r.url());
      });
      let release!: () => void, noticed!: () => void;
      const hold = new Promise<void>((r) => (release = r)),
        arrived = new Promise<void>((r) => (noticed = r));
      await page.route("**/api/artifact?**", async (route) => {
        if (
          new URL(route.request().url()).searchParams.get("path") ===
          task.delivery.patch_path
        ) {
          noticed();
          await hold;
        }
        await route.continue().catch(() => {});
      });
      try {
        await page.goto(target.url + "#/tasks");
        await page.locator('.kanban [data-task-id="' + task.id + '"]').click();
        await arrived;
        const inspector = page.getByRole("dialog", { name: "Task inspector" }),
          accept = inspector.getByRole("button", {
            name: "Accept verified changes",
            exact: true,
          });
        const summary = inspector.getByRole("group", {
          name: "Verified change summary",
          exact: true,
        });
        await expect(accept).toBeDisabled();
        await expect(summary).toHaveCount(0);
        release();
        await expect(summary).toBeVisible({ timeout: 3000 });
        await expect(accept).toBeEnabled();
        await expect(summary).toContainText(
          "Independent tests passed (exit code 0).",
        );
        await expect(summary).toContainText(
          files +
            " " +
            (files === 1 ? "file" : "files") +
            " · +" +
            plus +
            " / −" +
            minus,
        );
        const inspect = summary.getByRole("button", {
          name: "Review patch",
          exact: true,
        });
        await expect(accept).toBeInViewport();
        const sb = await summary.boundingBox(),
          ib = await inspect.boundingBox(),
          ab = await accept.boundingBox();
        expect(sb!.y + sb!.height).toBeLessThanOrEqual(ab!.y + ab!.height);
        expect(ib!.y).toBeLessThanOrEqual(ab!.y);
        for (const el of [inspect, accept]) {
          expect(
            await el.evaluate((n) => {
              const r = n.getBoundingClientRect(),
                x = r.x + r.width / 2,
                y = r.y + r.height / 2;
              const hit = document.elementFromPoint(x, y);
              return (
                y >= 0 &&
                y < innerHeight &&
                x >= 0 &&
                x < innerWidth &&
                !!hit &&
                n.contains(hit)
              );
            }),
          ).toBe(true);
        }
        await expect(inspector).toContainText(/separate owner actions/i);
        await inspect.click();
        await expect(
          inspector.getByRole("region", { name: "Artifact preview" }),
        ).toBeFocused();
        await expect(
          inspector.getByRole("region", { name: "Artifact preview" }),
        ).toContainText("greeting.py");
        expect(writes).toEqual([]);
      } finally {
        release();
      }
    },
  );
}
