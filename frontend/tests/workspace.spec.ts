import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const { origin, tokenFile } = fixtureTarget();
const token = readFileSync(tokenFile, "utf8").trim();
test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.goto("");
  await expect(
    page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();
});
test("real task state and inspector agree with the API", async ({
  page,
  request,
}) => {
  const r = await request.get(origin + "/api/state", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const s = await r.json();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  for (const col of ["To Do", "In Progress", "In Review", "Blocked", "Done"]) {
    const count = s.tasks.filter((t: { column: string }) => t.column === col).length;
    const heading = page.getByRole("heading", { name: `${col} ${count}`, exact: true });
    if (count) await expect(heading).toBeVisible();
    else await expect(heading).toHaveCount(0);
  }
  const task = s.tasks.find((t: { status: string }) => t.status === "done");
  test.skip(!task, "No real completed task on this host");
  await page.locator(`[data-task-id="${task.id}"]`).click();
  await expect(
    page.getByRole("dialog", { name: "Task inspector" }),
  ).toContainText(task.activity);
  if (task.graph_node) {
    const node = page.getByText("Workflow node: " + task.graph_node, { exact: true });
    await expect(node).toBeHidden();
    await page.getByText("Run details", { exact: true }).click();
    await expect(node).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("chat and composer share their center with Agents open", async ({ page }) => {
  for (const width of [390, 1080, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const agents = page.getByRole("button", { name: "Agents", exact: true });
    for (const expanded of ["false", "true"]) {
      await expect(agents).toHaveAttribute("aria-expanded", expanded);
      const stream = await page.locator(".chat-stream").boundingBox();
      const composer = await page.locator(".composer").boundingBox();
      expect(stream).not.toBeNull();
      expect(composer).not.toBeNull();
      expect(Math.abs(stream!.x + stream!.width / 2 - composer!.x - composer!.width / 2)).toBeLessThan(2);
      await agents.click();
    }
  }
});

test("model picker opens without shifting the composer and returns keyboard focus", async ({ page }) => {
  for (const width of [390, 850]) {
    await page.setViewportSize({ width, height: 840 });
    const setup = page.getByLabel("Model and effort", { exact: true });
    const runtime = page.getByLabel("Routing mode");
    const composer = page.locator(".composer");
    const before = await composer.boundingBox();
    await expect(runtime).toBeHidden();
    await setup.focus();
    await setup.press("Enter");
    await expect(runtime).toBeVisible();
    expect(await composer.boundingBox()).toEqual(before);
    await runtime.focus();
    await runtime.press("Escape");
    await expect(runtime).toBeHidden();
    await expect(setup).toBeFocused();
  }
});

test("the square stops waiting and preserves the draft", async ({ page }) => {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/chat/stream", async (route) => {
    await hold;
    await route.abort().catch(() => {});
  });
  try {
    const message = page.getByLabel("Message", { exact: true });
    await message.fill("A reply that has not arrived.");
    await page.getByRole("button", { name: "Send message" }).click();
    const stop = page.getByRole("button", { name: "Stop waiting" });
    await expect(stop.locator(".stop-glyph")).toBeVisible();
    await stop.click();
    await expect(page.getByRole("alert")).toContainText("Stopped waiting");
    await expect(message).toHaveValue("A reply that has not arrived.");
    await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  } finally {
    release();
  }
});

test("a successful reconnect clears the previous token error", async ({ page }) => {
  await page.evaluate(() => sessionStorage.removeItem("pawToken"));
  await page.addInitScript(() => sessionStorage.removeItem("pawToken"));
  await page.reload();
  const tokenField = page.getByLabel("Service token", { exact: true });
  const connect = page.getByRole("button", { name: "Connect workspace" });
  await tokenField.fill("invalid-test-token");
  await connect.click();
  await expect(page.getByRole("alert")).toContainText("Local service token required");
  await tokenField.fill(" " + token + " ");
  await connect.click();
  await expect(page.getByRole("dialog", { name: "Connect to Syntropic" })).toBeHidden();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("chat waits for the workspace before submitting", async ({ page }) => {
  let resume!: () => void;
  const ready = new Promise<void>((resolve) => { resume = resolve; });
  await page.route("**/api/state?**", async (route) => {
    await ready;
    await route.continue();
  });
  try {
    await page.reload();
    await page.getByLabel("Message", { exact: true }).fill("Implement greeting.py.");
    await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  } finally {
    resume();
  }
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});
test("local stream persists without creating a job", async ({
  page,
  request,
}) => {
  const state = () =>
    request
      .get(origin + "/api/state", {
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((r) => r.json());
  const before = await state();
  await page
    .getByLabel("Message", { exact: true })
    .fill("How many legs does a dog have?");
  await page.getByLabel("Message", { exact: true }).press("Control+Enter");
  await expect(
    page.getByText("A dog normally has four legs.", { exact: true }),
  ).toBeVisible();
  expect((await state()).task_total).toBe(before.task_total);
});

test("chat uses the first allowlisted repository when demo is unavailable", async ({ page, request }) => {
  const response = await request.get(origin + "/api/state", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const state = await response.json();
  const expected = state.resources.repositories[0];
  test.skip(!expected || state.resources.repositories.includes("demo"), "This state still allowlists demo");
  await page.getByRole("button", { name: "Run task", exact: true }).click();
  await expect(page.getByLabel("Repository", { exact: true })).toHaveValue(expected);
  let submitted: Record<string, unknown> | undefined;
  await page.route("**/api/chat/stream", async (route) => {
    submitted = route.request().postDataJSON();
    await route.fulfill({
      status: 200,
      headers: { "content-type": "application/x-ndjson" },
      body: JSON.stringify({ type: "result", data: { conversation: "playwright-fixture" } }) + "\n",
    });
  });
  await page.getByLabel("Message", { exact: true }).fill("fixture-only question");
  await page.getByRole("button", { name: "Queue task" }).click();
  await expect.poll(() => submitted?.repo).toBe(expected);
});
test("chat shows the recorded agents and times for its own task", async ({ page, request }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const state = await request.get(origin + "/api/state", { headers }).then((r) => r.json());
  const task = state.tasks.find((item: { status: string }) => item.status === "done");
  test.skip(!task, "A completed fixture task is required");
  const { agent_calls } = await request.get(
    origin + "/api/state?conversation=" + encodeURIComponent(task.conversation), { headers },
  ).then((r) => r.json());
  test.skip(!agent_calls?.length, "A recorded agent call is required");
  const call = agent_calls[0];
  await page.clock.setFixedTime(new Date((Math.max(call.created, task.completed_at) + 4 * 3600 + 60) * 1000));
  await page.addInitScript((id) => localStorage.setItem("pawConversation", id), task.conversation);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();

  const toggle = page.getByRole("button", { name: "Agents", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  const activity = page.getByRole("complementary", { name: "Agent activity" });
  await expect(activity.getByRole("heading", { name: "Recent agent calls" })).toBeVisible();
  const expectedStatus = task.route.multi_project ? `${task.repo} · done 4h ago` : "done 4h ago";
  const completed = activity.getByRole("button", { name: expectedStatus, exact: true });
  await expect(completed).toBeVisible();
  await expect(completed.locator("time")).toHaveAttribute("datetime", new Date(task.completed_at * 1000).toISOString());
  const row = activity.getByRole("button", { name: new RegExp(call.role, "i") }).first();
  await expect(row).not.toContainText(call.model);
  await expect(row.locator("time")).toHaveText("4h ago");
  await expect(row.locator("time")).toHaveAttribute("datetime", new Date(call.created * 1000).toISOString());
  await row.click({ timeout: 5000 });
  await expect(page.getByRole("dialog", { name: "Task inspector" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.getByRole("button", { name: "＋ New chat", exact: true }).click();
  await expect(activity.getByRole("heading", { name: "Recent agent calls" })).toHaveCount(0);
  await page.getByLabel("Message", { exact: true }).fill("How many legs does a dog have?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(activity.getByText("Built-in answer", { exact: true })).toBeVisible();
});
test("mobile navigation is keyboard accessible and fits", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.getByRole("button", { name: "Knowledge", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Knowledge", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
});

test("durable timeline replays in order after reconnect without duplicates", async ({
  page,
  request,
}) => {
  const snapshot = await request
    .get(origin + "/api/state", {
      headers: { Authorization: `Bearer ${token}` },
    })
    .then((r) => r.json());
  const task = snapshot.tasks.find(
    (t: { status: string; parent_id: string | null }) =>
      t.status === "done" && !t.parent_id,
  );
  test.skip(!task, "No real completed parent");
  async function open() {
    await page.getByRole("button", { name: "Tasks", exact: true }).click();
    await page.locator(`[data-task-id="${task.id}"]`).click();
    await page.getByText("Run details", { exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: "Agent event timeline" })
        .locator("li")
        .first(),
    ).toBeVisible();
  }
  await open();
  const first = await page
    .getByRole("region", { name: "Agent event timeline" })
    .locator("li")
    .first()
    .getAttribute("data-cursor");
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await page.reload();
  await open();
  await expect(page.locator(`[data-cursor="${first}"]`)).toBeVisible();
  const cursors = await page
    .getByRole("region", { name: "Agent event timeline" })
    .locator("li")
    .evaluateAll((nodes) =>
      nodes.map((n) => Number(n.getAttribute("data-cursor"))),
    );
  expect(cursors).toEqual([...new Set(cursors)].sort((a, b) => a - b));
});

test("rich module failure keeps the workspace and persisted reply usable", async ({
  page,
}) => {
  await page.route("**/prose-*.js", (route) => route.abort());
  await page.reload();
  await page.getByRole("button", { name: "＋ New chat", exact: true }).click();
  await page
    .getByLabel("Message", { exact: true })
    .fill("How many legs does a dog have?");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByText("A dog normally has four legs.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Reload formatting" }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Tasks", exact: true }),
  ).toBeVisible();
});

test("provider settings persist and bind a manual planner model without inference", async ({ page, request }) => {
  const initial = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  const original = (await initial.json()).settings.orchestration;
  const restorable = JSON.parse(JSON.stringify(original));
  for (const provider of Object.values(restorable.providers) as Record<string, unknown>[]) delete provider.credential_configured;
  try {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Providers, agents, and delivery", { exact: true }).click();
  await page.getByLabel("New provider ID").fill("browser-fixture");
  await page.getByRole("button", { name: "Add provider", exact: true }).click();
  const provider = page.locator(".provider-editor").filter({ hasText: "browser-fixture" });
  await provider.getByLabel("Enabled").check();
  await provider.getByLabel("browser-fixture model IDs").fill("fixture-model-v1");

  await page.getByLabel("planner selection").selectOption("manual");
  await page.getByLabel("planner Enabled").check();
  await page.getByLabel("planner backend").selectOption("api");
  await page.getByLabel("planner provider").selectOption("browser-fixture");
  await page.getByLabel("planner model").fill("fixture-model-v1");
  await page.getByRole("button", { name: "Save provider and orchestration settings" }).click();
  await expect.poll(async () => {
    const response = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
    const state = await response.json();
    return state.settings.orchestration;
  }, { timeout: 10000 }).toMatchObject({
    providers: { "browser-fixture": { models: ["fixture-model-v1"] } },
    roles: { planner: { mode: "manual", enabled: true, backend: "api", provider: "browser-fixture", model: "fixture-model-v1" } },
  });
  const response = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  const persisted = await response.json();
  const stored = persisted.settings.orchestration;
  expect(stored.providers["browser-fixture"].models).toEqual(["fixture-model-v1"]);
  expect(stored.roles.planner).toMatchObject({ mode: "manual", enabled: true, backend: "api", provider: "browser-fixture", model: "fixture-model-v1" });
  expect(JSON.stringify(stored.providers["browser-fixture"])).not.toContain("secret_ref");
  await page.reload();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Providers, agents, and delivery", { exact: true }).click();
  await expect(page.getByLabel("planner selection")).toHaveValue("manual");
  await expect(page.getByLabel("planner provider")).toHaveValue("browser-fixture");
  await expect(page.getByLabel("planner model")).toHaveValue("fixture-model-v1");
  } finally {
    const restored = await request.post(origin + "/api/settings", {
      headers: { Authorization: `Bearer ${token}` },
      data: { orchestration: restorable },
    });
    expect(restored.ok()).toBeTruthy();
  }
});

test("prepared PR status and confirmed link render from the task delivery snapshot", async ({ page, request }) => {
  const response = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  const state = await response.json();
  const task = state.tasks.find((candidate: { delivery?: { status?: string; pr_url?: string | null } }) => candidate.delivery);
  test.skip(!task, "No prepared delivery fixture is available");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.locator(`[data-task-id="${task.id}"]`).click();
  const delivery = page.getByRole("region", { name: "Prepared pull request" });
  await expect(delivery).toContainText(`Status: ${task.delivery.status}`);
  if (task.delivery.pr_url) {
    await expect(delivery.getByRole("link", { name: "Open confirmed pull request" })).toHaveAttribute("href", task.delivery.pr_url);
  }
});

test("owner can save and share a verified fix from the task inspector", async ({ page, request }) => {
  const response = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  const state = await response.json();
  const task = state.tasks.find((candidate: { status: string; route: { task_kind?: string }; artifacts: string[]; revision: number }) =>
    candidate.status === "done" && candidate.route.task_kind === "coding" &&
    candidate.artifacts.some((path) => path.endsWith(`/receipt-${candidate.revision}.json`)));
  test.skip(!task, "A completed verified coding fixture is required");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.locator(`[data-task-id="${task.id}"]`).click();
  const inspector = page.getByRole("dialog", { name: "Task inspector" });
  await inspector.getByText(/^(Save verified fix to memory|Verified fix saved)/).click();
  const symptom = `Blank name produces an empty greeting (${task.id})`;
  await inspector.getByLabel("Symptom").fill(symptom);
  await inspector.getByLabel("Root cause").fill("The greeting lacked a default for blank names");
  await inspector.getByLabel("Fix", { exact: true }).fill("Use friend as the default name");
  await inspector.getByLabel("Reproduction or verification check").fill("Run verifier with an empty name");
  await inspector.getByLabel("Reuse in").selectOption("global");
  await inspector.getByRole("button", { name: "Save verified fix", exact: true }).click();
  await expect(inspector.getByText("Verified fix saved · global")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Knowledge", exact: true }).click();
  await page.getByRole("button", { name: "Saved fixes", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved fixes" }).getByRole("heading", { name: symptom, exact: true })).toBeVisible();
});

test("mobile task filters show the matching task and restore keyboard focus", async ({ page, request }) => {
  const response = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  const task = (await response.json()).tasks.find((candidate: { status: string }) => candidate.status === "done");
  test.skip(!task, "A completed task fixture is required");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.getByLabel("Filter status").selectOption("done");
  const card = page.locator(`[data-task-id="${task.id}"]`);
  const box = await card.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await card.press("Enter");
  await expect(page.getByRole("dialog", { name: "Task inspector" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
  await page.getByLabel("Search tasks").fill("unmatched-fixture-task-title");
  await expect(page.getByRole("status")).toContainText("No tasks match these filters");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(card).toBeVisible();
});

test("patch review remains visible and an approval error survives polling", async ({ page, request }) => {
  const response = await request.get(origin + "/api/state", { headers: { Authorization: `Bearer ${token}` } });
  const task = (await response.json()).tasks.find((candidate: { status: string; delivery?: { status: string; patch_available: boolean } }) =>
    candidate.status === "done" && candidate.delivery?.status === "prepared" && candidate.delivery.patch_available);
  test.skip(!task, "A prepared delivery fixture is required");
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.locator(`[data-task-id="${task.id}"]`).click();
  const inspector = page.getByRole("dialog", { name: "Task inspector" });
  await inspector.getByRole("button", { name: "Review patch", exact: true }).click();
  const preview = inspector.getByRole("region", { name: "Artifact preview" });
  await expect(preview).toBeFocused();
  await expect(preview.getByRole("heading")).toHaveText(/\.patch$/);
  await page.route("**/api/task/action", route => route.fulfill({
    status: 400, contentType: "application/json", body: JSON.stringify({ error: "Fixture approval refused" }),
  }));
  await inspector.getByRole("button", { name: "Approve local commit" }).click();
  await expect(inspector.getByRole("alert")).toContainText("Fixture approval refused");
  await page.waitForResponse(r => r.url().includes("/api/state?") && r.ok());
  await expect(inspector.getByRole("alert")).toContainText("Fixture approval refused");
});

test("model discovery failure is visible and can be retried", async ({ page }) => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByText("Providers, agents, and delivery", { exact: true }).click();
  let calls = 0;
  await page.route("**/api/models?refresh=1", route => {
    calls++;
    return route.fulfill({
      status: calls === 1 ? 503 : 200,
      contentType: "application/json",
      body: calls === 1 ? JSON.stringify({ error: "Fixture provider offline" }) : "{}",
    });
  });
  const discover = page.getByRole("button", { name: "Discover configured models" });
  await discover.click();
  await expect(page.getByRole("alert")).toContainText("Check the provider connection");
  await discover.click();
  await expect(page.getByText("Discovery results refreshed.")).toBeVisible();
});

test("a configured effort is recorded by the backend for the selected model", async ({ page, request }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const state = await request.get(origin + "/api/state", { headers }).then((r) => r.json());
  const runtime = state.registry.runtimes.find((r: { id: string }) => r.id === "codex-chatgpt");
  const model = runtime?.models?.[0];
  const effort = runtime?.reasoning_efforts_by_model?.[model]?.find(
    (level: string) => level !== runtime.reasoning_effort,
  );
  test.skip(!effort || !runtime.available, "Fixture needs a Codex model with alternative efforts");

  await page.getByRole("button", { name: "Run task", exact: true }).click();
  const picker = page.getByLabel("Model and effort", { exact: true });
  await picker.click();
  const modelSettings = page.getByRole("group", { name: "Model and effort settings" });
  const slider = modelSettings.getByRole("slider", { name: "Reasoning effort" });
  const levels: string[] = runtime.reasoning_efforts_by_model[model];
  const effortIndex = levels.indexOf(effort);
  await slider.press("Home");
  for (let step = 0; step < effortIndex; step++) await slider.press("ArrowRight");
  const label = effort === "xhigh" ? "Extra high" : effort[0].toUpperCase() + effort.slice(1);
  await expect(slider).toHaveAttribute("aria-valuetext", label);
  await slider.press("Escape");
  const quick = page.getByLabel("Quick effort", { exact: true });
  await expect(quick).toContainText(label);
  await quick.click();
  const quickSettings = page.getByRole("group", { name: "Quick effort settings" });
  await expect(quickSettings.getByRole("slider")).toHaveAttribute("aria-valuetext", label);
  await quickSettings.getByRole("button", { name: "Reset reasoning effort" }).click();
  if (levels.includes("medium")) await expect(quickSettings.getByRole("slider")).toHaveAttribute("aria-valuetext", "Medium");
  const speed = quickSettings.getByRole("button", { name: /Fast mode/ });
  const allowFast = runtime.fast_models?.includes(model) === true;
  if (allowFast) {
    await speed.click();
    await expect(speed).toHaveAttribute("aria-pressed", "true");
    await speed.click();
    await expect(speed).toHaveAttribute("aria-pressed", "false");
    await speed.click();
  }
  const peak = levels[levels.length - 1];
  if (["max", "ultra", "ultracode"].includes(peak)) {
    await quickSettings.getByRole("slider").press("End");
    await expect(quickSettings.locator(".effort-control")).toHaveAttribute("data-intense", "true");
    await expect(quickSettings.locator(".effort-track em")).toHaveCSS("animation-name", "effort-highlight");
  }
  await quickSettings.getByRole("slider").press("Home");
  for (let step = 0; step < effortIndex; step++) await quickSettings.getByRole("slider").press("ArrowRight");
  await page.getByLabel("Message", { exact: true }).fill("Write a demo greeting for the configured effort check.");
  const response = page.waitForResponse((r) => r.url().endsWith("/api/chat/stream"));
  await page.getByRole("button", { name: "Queue task" }).click();
  const events = (await (await response).text()).trim().split("\n").map((line) => JSON.parse(line));
  expect(events.find((event) => event.type === "result")?.data.route.assignments.worker).toMatchObject({
    model,
    reasoning_effort: effort,
    ...(allowFast ? { fast_mode: true } : {}),
  });
  const rejected = await request.post(origin + "/api/chat", {
    headers,
    data: {
      text: "Verify that an undeclared effort never queues a task.",
      repo: state.resources.repositories[0],
      workflow: "single",
      override: "codex-chatgpt",
      reasoning_effort: "undeclared-test-effort",
    },
  });
  expect(rejected.ok()).toBe(false);
  expect((await rejected.json()).error).toContain("configured reasoning effort");
});

for (const [device, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]] as const) {
  test(`${device}: explicit Ask and Run task use different paths and review leads with evidence`, async ({ page, request }) => {
    const headers = { Authorization: `Bearer ${token}` };
    const state = () => request.get(origin + "/api/state", { headers }).then((r) => r.json());
    const before = await state();
    const reviewTask = before.tasks.find((t: { status: string; delivery?: { patch_available: boolean } }) =>
      t.status === "review" && t.delivery?.patch_available);
    test.skip(!reviewTask || !before.resources.repositories.length, "Needs an allowlisted repository and review fixture");
    await page.setViewportSize({ width, height });

    await expect(page.getByRole("button", { name: "Ask", exact: true })).toHaveAttribute("aria-pressed", "true");
    const input = page.getByLabel("Message", { exact: true });
    await input.fill("How many legs does a dog have?");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("A dog normally has four legs.", { exact: true })).toBeVisible();
    expect((await state()).task_total).toBe(before.task_total);

    const title = `Write a greeting for the ${device} UX check`;
    await page.getByRole("button", { name: "Run task", exact: true }).click();
    await expect(page.getByLabel("Repository")).toHaveValue(before.resources.repositories[0]);
    await input.fill(title);
    await page.getByRole("button", { name: "Queue task", exact: true }).click();
    await expect(page.getByRole("main").getByRole("heading", { name: title })).toBeVisible();
    expect((await state()).task_total).toBe(before.task_total + 1);

    if (device === "mobile") await page.getByRole("button", { name: "Toggle sidebar" }).click();
    await page.getByRole("button", { name: "Tasks", exact: true }).click();
    await page.locator(`[data-task-id="${reviewTask.id}"]`).click();
    const inspector = page.getByRole("dialog", { name: "Task inspector" });
    const preview = inspector.getByRole("region", { name: "Artifact preview" });
    const accept = inspector.getByRole("button", { name: "Accept verified changes" });
    await expect(inspector.getByText("Independent tests passed (exit code 0).")).toBeVisible();
    await expect(preview.getByText(/diff --git/)).toBeVisible();
    await expect(accept).toBeEnabled();
    await expect(inspector.getByRole("button", { name: "Approve local commit" })).toHaveCount(0);
    expect(await accept.evaluate((button) => Boolean(
      button.closest("section")?.querySelector(".artifact-preview")?.compareDocumentPosition(button) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

for (const [device, width] of [["desktop", 1440], ["mobile", 390]] as const) {
  test(`${device}: one chat submits two projects and reviews each patch independently`, async ({ page, request }) => {
    test.setTimeout(55_000);
    const headers = { Authorization: `Bearer ${token}` };
    const initial = await (await request.get(origin + "/api/state", { headers })).json();
    const repositories: string[] = initial.resources.repositories;
    test.skip(!process.env.SYNTROPIC_MULTI_PROJECT_FIXTURE || repositories.length < 2, "Requires two disposable repositories and a running fixture worker");
    const [primary, secondary] = repositories;
    await page.setViewportSize({ width, height: 850 });
    await page.getByRole("button", { name: "Run task", exact: true }).click();
    await page.getByRole("combobox", { name: "Repository", exact: true }).selectOption(primary);
    await page.getByText("Add projects", { exact: true }).click();
    await page.getByRole("checkbox", { name: secondary }).check();
    await expect(page.getByText("2 projects", { exact: true })).toBeVisible();
    await page.getByText(`Configure ${secondary}`, { exact: true }).click();
    await page.getByLabel(`Upstream repository for ${secondary}`, { exact: true }).selectOption(primary);
    const panel = await page.getByRole("group", { name: "Additional repositories" }).boundingBox();
    expect(panel?.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("checkbox", { name: secondary })).toBeHidden();
    await page.getByRole("textbox", { name: "Message", exact: true }).fill(`Implement the greeting fallback in both repositories (${device} fixture)`);
    const submit = page.waitForResponse((response) => response.url().endsWith("/api/chat/stream"));
    await page.getByRole("button", { name: "Queue task", exact: true }).click();
    const output = (await (await submit).text()).trim().split("\n").map((line) => JSON.parse(line));
    const { conversation, task_ids: ids } = output.find((event) => event.type === "result").data;
    expect(ids).toHaveLength(2);
    const state = async () => {
      const response = await request.get(origin + "/api/state?conversation=" + conversation, { headers });
      const data = await response.json();
      return ids.map((id: string) => data.tasks.find((task: { id: string }) => task.id === id));
    };
    await expect.poll(async () => (await state()).map((task: { status: string }) => task.status), { timeout: 30_000 }).toEqual(["review", "review"]);
    const inspector = page.getByRole("dialog", { name: "Task inspector" });
    const progress = page.getByRole("region", { name: "Repository progress" });
    await expect(progress).toContainText(`Tested against ${primary} · revision 1`);
    await expect(progress.getByText("Stopped at patch review · owner approval pending")).toHaveCount(2);
    await expect(progress.getByText("Independent tests · Passed (exit code 0)")).toHaveCount(2);
    for (const [index, repo] of [primary, secondary].entries()) {
      const card = page.locator(`.chat-stream [data-task-id="${ids[index]}"]`);
      await expect(card).toContainText(repo);
      await card.click();
      await expect(inspector.getByText(`Repository · ${repo}`, { exact: true })).toBeVisible();
      await expect(inspector.getByText("Independent tests passed (exit code 0).")).toBeVisible();
      await expect(inspector.getByRole("region", { name: "Artifact preview" })).toContainText("greeting.py");
      await expect(inspector.getByRole("button", { name: "Accept verified changes" })).toBeEnabled();
      if (index === 0) {
        await inspector.getByRole("button", { name: "Accept verified changes" }).click();
        await expect.poll(async () => (await state()).map((task: { status: string }) => task.status), { timeout: 30_000 }).toEqual(["done", "review"]);
      }
      await page.keyboard.press("Escape");
    }
  });
}
