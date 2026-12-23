import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
const headers = { Authorization: "Bearer " + token };
type EventReceipt = { cursor: number; revision: number; task_id: string };

async function inspectedTask(page: Page, request: APIRequestContext) {
  const state = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  const task = state.tasks.find(
    (t: { status: string; delivery?: { patch_available: boolean } }) =>
      t.status === "review" && t.delivery?.patch_available,
  );
  expect(task).toBeTruthy();
  const cursors: number[] = [];
  for (;;) {
    const response = await request.get(
      target.origin +
        "/api/events?" +
        new URLSearchParams({
          task: task.id,
          revision: String(task.revision),
          after: String(cursors.at(-1) || 0),
        }),
      { headers },
    );
    expect(response.ok()).toBe(true);
    const receipt = await response.json();
    expect(
      receipt.events.every(
        (e: EventReceipt) =>
          e.task_id === task.id && e.revision === task.revision,
      ),
    ).toBe(true);
    cursors.push(...receipt.events.map((e: EventReceipt) => e.cursor));
    if (!receipt.has_more) break;
  }
  expect(cursors.length).toBeGreaterThan(0);
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.goto(target.url + "#/tasks");
  await page.locator('.kanban [data-task-id="' + task.id + '"]').click();
  const dialog = page.getByRole("dialog", { name: "Task inspector" });
  await expect(dialog.getByText("Run details", { exact: true })).toBeVisible();
  return { dialog, cursors };
}

test("timeline reads and live subscriptions belong only to the visible run disclosure", async ({
  page,
  request,
}) => {
  const reads: string[] = [],
    writes: string[] = [];
  page.on("request", (r) => {
    const p = new URL(r.url()).pathname;
    if (p.startsWith("/api/events")) reads.push(p);
    if (r.method() === "POST") writes.push(p);
  });
  // Observe native AbortSignals without altering the real requests or their bodies.
  await page.addInitScript(() => {
    const f = window.fetch.bind(window);
    const win = window as typeof window & { timelineAborts: number };
    win.timelineAborts = 0;
    window.fetch = (...args) => {
      if (String(args[0]).includes("/api/events/stream"))
        args[1]?.signal?.addEventListener(
          "abort",
          () => {
            win.timelineAborts++;
          },
          { once: true },
        );
      return f(...args);
    };
  });
  const { dialog, cursors } = await inspectedTask(page, request);
  const details = dialog.getByText("Run details", { exact: true }),
    mounted = dialog.locator('[aria-label="Agent event timeline"]');
  expect(reads).toEqual([]);
  await expect(mounted).toHaveCount(0);
  const ids = () =>
    mounted
      .locator("li[data-cursor]")
      .evaluateAll((rows) =>
        rows.map((x) => Number(x.getAttribute("data-cursor"))),
      );
  await details.click();
  await expect.poll(ids).toEqual(cursors);
  await expect
    .poll(() => reads.filter((p) => p.endsWith("/stream")).length)
    .toBe(1);
  await details.click();
  await expect(mounted).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as typeof window & { timelineAborts: number }).timelineAborts,
      ),
    )
    .toBe(1);
  const afterClose = reads.length;
  await details.click();
  await expect.poll(ids).toEqual(cursors);
  await expect.poll(() => reads.length).toBeGreaterThan(afterClose);
  expect(writes).toEqual([]);
});

test("normal service stream renewal is quiet; a real connection failure stays visible and preserves the last event", async ({
  page,
  request,
}) => {
  test.setTimeout(65000);
  const { dialog, cursors } = await inspectedTask(page, request);
  await dialog.getByText("Run details", { exact: true }).click();
  const timeline = dialog.getByRole("region", { name: "Agent event timeline" });
  await expect(timeline.locator("li").last()).toHaveAttribute(
    "data-cursor",
    String(cursors.at(-1)),
  );
  await timeline.evaluate((el) => {
    const win = window as typeof window & { timelineWarnings: string[] };
    win.timelineWarnings = [];
    const observer = new MutationObserver(() => {
      for (const node of el.querySelectorAll('[role="status"]')) {
        if (
          node.textContent &&
          /reconnect|interrupt|ended|failed|network/i.test(node.textContent)
        )
          win.timelineWarnings.push(node.textContent);
      }
    });
    observer.observe(el, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  // A genuine server subscription expires at ~25s. Capture its successor, then simulate a
  // separate network outage without changing the healthy service's earlier response.
  let hit!: () => void, release!: () => void;
  const held = new Promise<void>((r) => (hit = r)),
    resume = new Promise<void>((r) => (release = r));
  await page.route(
    "**/api/events/stream?*",
    async (route) => {
      hit();
      await resume;
      await route.abort("connectionfailed").catch(() => {});
    },
    { times: 1 },
  );
  try {
    await Promise.race([
      held,
      new Promise((_, reject) =>
        setTimeout(
          () => reject(Error("Healthy service did not renew its stream")),
          36500,
        ),
      ),
    ]);
    expect(
      await page.evaluate(
        () =>
          (window as typeof window & { timelineWarnings: string[] })
            .timelineWarnings,
      ),
    ).toEqual([]);
  } finally {
    release();
  }
  await expect(timeline.getByRole("status")).toContainText(
    /reconnect|interrupt|unavailable|fetch|network|failed/i,
  );
  await expect(timeline.locator("li").last()).toHaveAttribute(
    "data-cursor",
    String(cursors.at(-1)),
  );
  await expect(timeline.getByRole("status")).toHaveCount(0);
  const after = await timeline
    .locator("li")
    .evaluateAll((rows) =>
      rows.map((x) => Number(x.getAttribute("data-cursor"))),
    );
  expect(after).toEqual(cursors);
});
