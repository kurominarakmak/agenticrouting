import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";

const target = fixtureTarget();
const token = readFileSync(target.tokenFile, "utf8").trim();
const headers = { Authorization: "Bearer " + token };
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (key) => sessionStorage.setItem("pawToken", key),
    token,
  );
  await page.goto(target.url);
  await expect(
    page.getByRole("button", { name: "Send message", exact: true }),
  ).toBeVisible();
});
async function visit(page: Page, name: string) {
  const item = page
    .getByRole("navigation", { name: "Workspace", exact: true })
    .getByRole("button", { name, exact: true });
  if (!(await item.isVisible()))
    await page
      .getByRole("button", { name: "Toggle sidebar", exact: true })
      .click();
  await item.click();
}

test("four primary phone destinations are one tap away and do not cover the composer or dispatch anything", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST") writes.push(req.url());
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 740 });
    const quick = page.getByRole("navigation", {
      name: "Quick navigation",
      exact: true,
    });
    await expect(quick).toBeVisible({ timeout: 3000 });
    await expect(quick.getByRole("link")).toHaveCount(4);
    for (const [name, heading] of [
      ["Tasks", "Tasks"],
      ["Knowledge", "Knowledge"],
      ["Models", "Models & Harnesses"],
      ["Chat", ""],
    ]) {
      const link = quick.getByRole("link", { name, exact: true });
      const size = await link.boundingBox();
      expect(size!.width).toBeGreaterThanOrEqual(44);
      expect(size!.height).toBeGreaterThanOrEqual(44);
      await link.click();
      await expect(link).toHaveAttribute("aria-current", "page");
      if (heading)
        await expect(
          page.getByRole("heading", { name: heading, level: 1 }),
        ).toBeInViewport();
    }
    const compose = await page.locator(".composer").boundingBox(),
      nav = await quick.boundingBox();
    expect(compose!.y + compose!.height).toBeLessThanOrEqual(nav!.y + 1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(
    page.getByRole("navigation", { name: "Quick navigation" }),
  ).toBeHidden();
  expect(writes).toEqual([]);
});

test("new screen starts with its own heading, not scroll inherited from another screen", async ({
  page,
}) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 660 });
    await visit(page, "Models / Harnesses");
    const main = page.getByRole("main");
    await main.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    await visit(page, "Settings");
    const h = await page
      .getByRole("heading", { name: "Settings", level: 1 })
      .boundingBox();
    expect(h!.y).toBeGreaterThanOrEqual((await main.boundingBox())!.y - 2);
  }
});

test("provider settings navigates directly to the open provider editor and preserves configuration", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await visit(page, "Models / Harnesses");
  await page
    .getByRole("button", { name: "Provider settings", exact: true })
    .click();
  const providers = page.getByRole("heading", {
    name: "Provider adapters",
    exact: true,
  });
  await expect(providers).toBeInViewport({ timeout: 3000 });
  await expect(providers).toBeFocused();
  await expect(
    page.getByRole("textbox", { name: "New provider ID", exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("model budget exposes the actual recorded local call limit and explicit units, never subscription quota", async ({
  page,
  request,
}) => {
  const s = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  const budget = s.registry.runtimes.find(
    (r: { execution_budget?: unknown }) => r.execution_budget,
  ).execution_budget;
  expect(budget).toHaveProperty("remaining");
  await visit(page, "Models / Harnesses");
  const panel = page.getByRole("region", {
    name: "Workspace execution budget",
    exact: true,
  });
  await expect(panel).toBeVisible({ timeout: 3000 });
  for (const [field, value] of [
    ["Used", budget.used],
    ["Remaining", budget.remaining],
    ["Limit", budget.limit],
  ]) {
    await expect(
      panel.getByText(field, { exact: true }).locator(".."),
    ).toContainText(String(value) + " calls");
  }
  await expect(panel).toContainText(/not (a |your )?subscription quota/i);
  await expect(panel).not.toContainText(/resets|plan credits|per month/i);
});
test("next request context tells the exact selected projects and runtime without leaking into Ask", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const context = page.getByRole("region", {
    name: "Next request context",
    exact: true,
  });
  await expect(context).toContainText(/Automatic routing|Workspace routing/, {
    timeout: 3000,
  });
  await page.getByRole("button", { name: "Run task", exact: true }).click();
  await page.getByLabel("Repository", { exact: true }).selectOption("studio");
  await page.getByText("Add projects", { exact: true }).click();
  const sheet = page.getByRole("dialog", {
    name: "Project options",
    exact: true,
  });
  await sheet.getByRole("checkbox", { name: "canvas", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(context).toContainText("studio");
  await expect(context).toContainText("canvas");
  await expect(context).toContainText("fixture-native-model");
  await expect(context).toContainText(/effort/i);
  await page.getByRole("button", { name: "Ask", exact: true }).click();
  await expect(context).not.toContainText(/studio|canvas/);
  expect(writes).toEqual([]);
});

test("selected task docks beside the board on desktop and puts owner decision before raw diff on phone", async ({
  page,
  request,
}) => {
  const s = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  const task = s.tasks.find(
    (t: { status: string; delivery?: { patch_available: boolean } }) =>
      t.status === "review" && t.delivery?.patch_available,
  );
  expect(task).toBeTruthy();
  await visit(page, "Tasks");
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 740 });
    await page.locator('.kanban [data-task-id="' + task.id + '"]').click();
    const dialog = page.getByRole("dialog", {
      name: "Task inspector",
      exact: true,
    });
    const accept = dialog.getByRole("button", {
      name: "Accept verified changes",
      exact: true,
    });
    await expect(accept).toBeEnabled();
    if (width === 1440) {
      const box = await dialog.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(1440 - 550);
      expect(box!.width).toBeLessThanOrEqual(510);
      expect(box!.x + box!.width).toBeGreaterThanOrEqual(1435);
    } else {
      expect((await dialog.boundingBox())!.width).toBeGreaterThanOrEqual(310);
      const preview = dialog.getByRole("region", {
        name: "Artifact preview",
        exact: true,
      });
      expect((await accept.boundingBox())!.y).toBeLessThan(
        (await preview.boundingBox())!.y,
      );
      await expect(accept).toBeInViewport();
    }
    await expect(
      dialog.getByText("Revision " + task.revision, { exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("saved fix keeps its source repository and saved revision distinct from its sharing scope", async ({
  page,
  request,
}) => {
  const s = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  const task = s.tasks.find(
    (t: {
      status: string;
      route: { task_kind?: string };
      artifacts: string[];
      revision: number;
    }) =>
      t.status === "done" &&
      t.route.task_kind === "coding" &&
      t.artifacts.some((p) => p.endsWith("/receipt-" + t.revision + ".json")),
  );
  expect(task).toBeTruthy();
  const symptom = "A blank display name produces no greeting";
  const save = await request.post(target.origin + "/api/memory/verified-fix", {
    headers,
    data: {
      task_id: task.id,
      conversation: task.conversation,
      revision: task.revision,
      scope: "global",
      share_frontier: false,
      symptom,
      cause: "Empty argument lacked a default",
      fix: "Use a fallback name",
      check: "Verified with a blank name",
    },
  });
  expect(save.ok()).toBeTruthy();
  await visit(page, "Knowledge");
  await page.getByRole("button", { name: "Saved fixes", exact: true }).click();
  const row = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: symptom, exact: true }) });
  await expect(row).toContainText("All projects");
  await expect(row).toContainText(task.repo);
  await expect(row).toContainText("Saved from revision " + task.revision);
  await row.getByText("Cause and verification", { exact: true }).click();
  await expect(row).toContainText("Verified with a blank name");
  await expect(row).toContainText("Exit code 0");
  await expect(row).toContainText("wiki/verified-fixes/");
  await expect(row).toContainText("raw/verified-fixes/");
  await row
    .getByRole("button", { name: "Open source task", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Task inspector" }),
  ).toContainText(task.title);
});

for (const width of [390, 1440]) {
  test(`a matched experiment persists its baseline and metrics at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 850 });
    await visit(page, "Knowledge");
    await page
      .getByRole("button", { name: "Goals and experiments", exact: true })
      .click();
    const panel = page.getByRole("region", { name: "Goals and experiments" });
    const title = `Measure team reliability at ${width}px`;
    await panel.getByLabel("Record type").selectOption("experiment");
    await panel.getByLabel("Title", { exact: true }).fill(title);
    await panel
      .getByLabel("Objective")
      .fill("Compare verified task completion.");
    await panel.getByLabel("Hypothesis").fill("Team finds more edge cases.");
    await panel
      .getByLabel("Baseline")
      .fill("Single Agent with the same worker.");
    await panel
      .getByLabel("Metrics")
      .fill("Independent acceptance and elapsed time.");
    await panel
      .getByLabel("Acceptance criteria")
      .fill("All acceptance cases must pass.");
    await panel.getByRole("button", { name: "Save record" }).click();
    await expect(panel.getByRole("button", { name: title })).toBeVisible();
    await page.reload();
    await page
      .getByRole("button", { name: "Goals and experiments", exact: true })
      .click();
    await panel.getByRole("button", { name: title }).click();
    await expect(panel.getByLabel("Baseline")).toHaveValue(
      "Single Agent with the same worker.",
    );
  });
}

test("repo wiki shows independent evidence and opens the exact patch", async ({
  page,
  request,
}) => {
  const api = target.origin + "/api/knowledge/project-wiki";
  expect((await request.get(api + "?repo=canvas")).status()).toBe(401);
  expect(
    (await request.get(api + "?repo=../../outside", { headers })).status(),
  ).toBe(400);
  await visit(page, "Knowledge");
  await page.getByRole("button", { name: "Repo wiki", exact: true }).click();
  const wiki = page.getByRole("region", {
    name: "Repository wiki",
    exact: true,
  });
  const repo = wiki.getByRole("combobox", { name: "Repository", exact: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 780 });
    const reads: string[] = [];
    const capture = (req: { url(): string }) => {
      const url = new URL(req.url());
      if (
        url.pathname === "/api/artifact" &&
        url.searchParams.has("expected_sha256")
      )
        reads.push(url.searchParams.get("path") || "");
    };
    page.on("request", capture);
    try {
      await repo.selectOption("studio");
      const studio = wiki
        .getByRole("article")
        .filter({ hasText: "blank display names" });
      await expect(studio).toContainText("greeting.py");
      await expect(studio).toContainText("Passed (exit code 0)");
      await repo.selectOption("canvas");
      await expect(studio).toHaveCount(0);
      const canvas = wiki
        .getByRole("article")
        .filter({ hasText: "companion project" });
      await expect(canvas).toContainText("Owner approval pending");
      await canvas
        .getByRole("button", { name: "Open patch", exact: true })
        .click();
      const inspector = page.getByRole("dialog", { name: "Task inspector" });
      await expect(inspector).toContainText("Repository · canvas");
      await expect(
        inspector.getByRole("region", { name: "Artifact preview" }),
      ).toContainText("greeting.py");
      await expect(
        inspector.getByRole("button", { name: "Accept verified changes" }),
      ).toBeEnabled();
      expect(
        reads.some((path) => path.endsWith("prepared-pr-1.patch")),
      ).toBeTruthy();
      await page.keyboard.press("Escape");
      await expect(wiki).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
    } finally {
      page.off("request", capture);
    }
  }
});
