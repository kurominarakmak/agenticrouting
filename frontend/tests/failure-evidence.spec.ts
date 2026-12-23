import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
import type { Task } from "../src/api";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim(),
  headers = { Authorization: "Bearer " + token };
const marker = "Fixture acceptance marker: the greeting check failed.";
const selectors = {
  with: "Implement an isolated greeting with a failed acceptance check",
  without: "Implement a greeting in an interrupted local worker",
};
async function setup(
  page: Page,
  req: APIRequestContext,
  title: string,
  width: number,
) {
  const snapshot = await (
    await req.get(target.origin + "/api/state", { headers })
  ).json();
  const task = (snapshot.tasks as Task[]).find((t) => t.title === title)!;
  expect(task?.status).toBe("failed");
  const reads: string[] = [],
    posts: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (r.method() === "POST") posts.push(u.pathname);
    if (u.pathname === "/api/artifact")
      reads.push(u.searchParams.get("path") || "");
  });
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.setViewportSize({ width, height: width === 320 ? 740 : 900 });
  await page.goto(target.url + "#/tasks");
  await page.locator('.kanban [data-task-id="' + task.id + '"]').click();
  const dialog = page.getByRole("dialog", {
    name: "Task inspector",
    exact: true,
  });
  await expect(
    dialog.getByRole("heading", { name: task.title, exact: true }),
  ).toBeVisible();
  return { task, dialog, reads, posts };
}
for (const width of [320, 1440]) {
  test(
    "a failed verifier links its own current recorded evidence before deliberate retry at " +
      width,
    async ({ page, request }) => {
      const { task, dialog, reads, posts } = await setup(
        page,
        request,
        selectors.with,
        width,
      );
      const receiptPath = task.artifacts.find((a) =>
        a.endsWith("/receipt-" + task.revision + ".json"),
      )!;
      const raw = await (
        await request.get(
          target.origin +
            "/api/artifact?" +
            new URLSearchParams({ path: receiptPath }),
          { headers },
        )
      ).text();
      const receipt = JSON.parse(raw);
      expect(receipt.revision).toBe(task.revision);
      expect(receipt.exit_code).toBe(1);
      expect(task.artifacts).toContain(receipt.verification_log);
      expect(task.activity).toBe(task.error);
      expect((await dialog.innerText()).split(task.error).length - 1).toBe(1);
      const inspect = dialog.getByRole("button", {
          name: /view verification evidence|inspect failed check/i,
        }),
        retry = dialog.getByRole("button", { name: "Retry task", exact: true });
      await expect(inspect).toBeVisible();
      await expect(inspect).toBeInViewport();
      expect((await inspect.boundingBox())!.y).toBeLessThan(
        (await retry.boundingBox())!.y,
      );
      await expect(
        dialog.getByRole("button", { name: "Accept verified changes" }),
      ).toHaveCount(0);
      await expect(
        dialog.getByRole("button", { name: /save (?:a |this )?verified fix/i }),
      ).toHaveCount(0);
      expect(reads).toEqual([]);
      await inspect.click();
      const evidence = dialog.getByRole("region", {
        name: "Verification evidence",
        exact: true,
      });
      await expect(evidence).toContainText(
        /exit(?:ed)?(?: code)?\s*[:·]?\s*1\b/i,
      );
      expect(reads).toEqual([receiptPath]);
      await expect(evidence).not.toContainText(marker);
      await evidence
        .getByRole("button", {
          name: /open verification output|view verification output/i,
        })
        .click();
      const output = dialog.getByRole("region", {
        name: "Run artifact",
        exact: true,
      });
      await expect(output).toContainText(marker);
      expect(reads).toEqual([receiptPath, receipt.verification_log]);
      expect(posts).toEqual([]);
    },
  );
}
test("a worker that stopped before verification never borrows acceptance evidence from another job", async ({
  page,
  request,
}) => {
  const { task, dialog, reads, posts } = await setup(
    page,
    request,
    selectors.without,
    390,
  );
  expect(
    task.artifacts.some((a) =>
      a.endsWith("/receipt-" + task.revision + ".json"),
    ),
  ).toBe(false);
  await expect(dialog).toContainText(
    /no (?:current )?verification (?:evidence|result|record).*?(?:this |current )?revision/i,
  );
  await expect(
    dialog.getByRole("button", {
      name: /view verification evidence|open verification output|accept verified changes|save verified fix/i,
    }),
  ).toHaveCount(0);
  await expect(dialog).not.toContainText(
    /independent tests (?:passed|failed)|fixture acceptance marker/i,
  );
  expect(reads).toEqual([]);
  expect(posts).toEqual([]);
});
test("an unavailable output after a true current failed receipt stays unavailable and never retries a task", async ({
  page,
  request,
}) => {
  const { task, dialog, reads, posts } = await setup(
    page,
    request,
    selectors.with,
    390,
  );
  const path = task.artifacts.find((a) =>
    a.endsWith("/receipt-" + task.revision + ".json"),
  )!;
  const receipt = JSON.parse(
    await (
      await request.get(
        target.origin + "/api/artifact?" + new URLSearchParams({ path }),
        { headers },
      )
    ).text(),
  );
  // Controlled transport seam for retention between a genuine snapshot and the explicit read.
  await page.route("**/api/artifact?*", (r) =>
    new URL(r.request().url()).searchParams.get("path") ===
    receipt.verification_log
      ? r.fulfill({
          status: 404,
          contentType: "application/json",
          json: { error: "The verification output is unavailable." },
        })
      : r.continue(),
  );
  await dialog
    .getByRole("button", {
      name: /view verification evidence|inspect failed check/i,
    })
    .click();
  await dialog
    .getByRole("button", {
      name: /open verification output|view verification output/i,
    })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(
    /unavailable|cannot read|could not read/i,
  );
  await expect(dialog).not.toContainText(marker);
  expect(reads).toEqual([path, receipt.verification_log]);
  expect(posts).toEqual([]);
});
