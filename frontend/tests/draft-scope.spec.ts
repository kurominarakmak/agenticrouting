import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
const headers = { Authorization: "Bearer " + token };
const message = (page: Page) =>
  page.getByRole("textbox", { name: "Message", exact: true });
const repo = (page: Page) =>
  page.getByRole("combobox", { name: "Repository", exact: true });
const state = (req: APIRequestContext) =>
  req.get(target.origin + "/api/state", { headers }).then((r) => r.json());
async function context(page: Page, req: APIRequestContext, n: number) {
  const make = async (p: string) => {
    const text = "How many legs does a dog have" + p;
    const resp = await req.post(target.origin + "/api/chat", {
      headers,
      data: { text, workflow: "ask", override: "auto" },
    });
    expect(resp.status()).toBe(200);
    const data = await resp.json();
    expect(data.route.runtime).toBe("deterministic");
    return { id: data.conversation as string, title: text };
  };
  const a = await make("?!".repeat(n)),
    b = await make("!?".repeat(n));
  await page.addInitScript(
    ({ t, c }) => {
      sessionStorage.setItem("pawToken", t);
      localStorage.setItem("pawConversation", c);
    },
    { t: token, c: a.id },
  );
  await page.goto(target.url);
  await expect(page.locator("article.chat-message.user")).toContainText(
    a.title,
  );
  const writes: Record<string, unknown>[] = [];
  await page.route("**/api/chat/stream", async (route) => {
    writes.push(route.request().postDataJSON());
    await route.abort();
  });
  return { a, b, writes };
}
async function visit(page: Page, thread: { id: string; title: string }) {
  const nav = page.getByRole("region", {
    name: "Recent conversations",
    exact: true,
  });
  if (!(await nav.isVisible()))
    await page
      .getByRole("button", { name: "Toggle sidebar", exact: true })
      .click();
  await nav.getByRole("button", { name: thread.title, exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("pawConversation")))
    .toBe(thread.id);
  await expect(page.locator("article.chat-message.user").first()).toContainText(
    thread.title,
  );
}
async function mode(page: Page, kind: "Ask" | "Run task") {
  const control = page.getByRole("button", { name: kind, exact: true });
  if ((await control.getAttribute("aria-pressed")) !== "true")
    await control.click();
}
for (const [n, width] of [390, 1440].entries()) {
  test(
    "restoring an unsent Ask never borrows a different chat's task or repository at " +
      width,
    async ({ page, request }) => {
      await page.setViewportSize({ width, height: 850 });
      const { a, b, writes } = await context(page, request, n + 2);
      await message(page).fill("แค่อธิบาย อย่าแก้โค้ด");
      await visit(page, b);
      await mode(page, "Run task");
      await repo(page).selectOption("canvas");
      await message(page).fill("Change only B");
      await visit(page, a);
      await expect(message(page)).toHaveValue("แค่อธิบาย อย่าแก้โค้ด");
      await expect(
        page.getByRole("button", { name: "Ask", exact: true }),
      ).toHaveAttribute("aria-pressed", "true");
      await message(page).press("Control+Enter");
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0]).toMatchObject({
        conversation: a.id,
        text: "แค่อธิบาย อย่าแก้โค้ด",
        workflow: "ask",
        repo: "",
        override: "auto",
      });
      expect(writes[0]).not.toHaveProperty("projects");
    },
  );
}
test("projects, dependencies, notes, effort, speed and workflow belong to their own draft", async ({
  page,
  request,
}) => {
  const { a, b, writes } = await context(page, request, 4);
  await mode(page, "Run task");
  await repo(page).selectOption("studio");
  await page.getByLabel("Execution mode", { exact: true }).selectOption("team");
  await page.locator(".project-picker > summary").click();
  await page.getByRole("checkbox", { name: "canvas", exact: true }).check();
  await page.getByText("Configure canvas", { exact: true }).click();
  await page
    .getByLabel("Upstream repository for canvas", { exact: true })
    .selectOption("studio");
  await page
    .getByLabel("Agent instructions for canvas", { exact: true })
    .fill("Wait for the studio patch.");
  await page.keyboard.press("Escape");
  await page.getByLabel("Model and effort", { exact: true }).click();
  const controls = page.getByRole("group", {
    name: "Model and effort settings",
  });
  await controls.getByRole("slider", { name: "Reasoning effort" }).press("End");
  await controls.getByRole("button", { name: /Fast mode/ }).click();
  await page.keyboard.press("Escape");
  await message(page).fill("A two-repository change");
  await visit(page, b);
  await mode(page, "Run task");
  await repo(page).selectOption("canvas");
  await page
    .getByLabel("Execution mode", { exact: true })
    .selectOption("single");
  await message(page).fill("B standalone");
  await visit(page, a);
  await expect(message(page)).toHaveValue("A two-repository change");
  await expect(repo(page)).toHaveValue("studio");
  await expect(page.getByLabel("Execution mode", { exact: true })).toHaveValue(
    "team",
  );
  await message(page).press("Control+Enter");
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    conversation: a.id,
    text: "A two-repository change",
    workflow: "team",
    repo: "studio",
    projects: ["studio", "canvas"],
    project_dependencies: { canvas: "studio" },
    project_instructions: { canvas: "Wait for the studio patch." },
    override: "codex-chatgpt",
    reasoning_effort: "max",
    fast_mode: true,
  });
});
test("a fresh chat does not inherit configured resources or implicit task intent", async ({
  page,
  request,
}) => {
  const { writes } = await context(page, request, 5);
  await mode(page, "Run task");
  await repo(page).selectOption("studio");
  await page.getByLabel("Execution mode", { exact: true }).selectOption("team");
  await page.locator(".project-picker > summary").click();
  await page.getByRole("checkbox", { name: "canvas", exact: true }).check();
  await page.keyboard.press("Escape");
  await message(page).fill("Keep my previous scope in its own chat.");
  await page.getByRole("button", { name: "＋ New chat", exact: true }).click();
  await expect(message(page)).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Ask", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await mode(page, "Run task");
  await expect(page.getByLabel("Execution mode", { exact: true })).toHaveValue(
    "single",
  );
  await expect(page.locator(".project-picker > summary")).toHaveText(
    "Add projects",
  );
  expect(writes).toEqual([]);
});
test("a removed repository blocks queue instead of selecting a different current repository", async ({
  page,
  request,
}) => {
  const { writes } = await context(page, request, 6);
  await mode(page, "Run task");
  await repo(page).selectOption("studio");
  await message(page).fill("Only if studio still exists");
  await page.route("**/api/state?**", async (route) => {
    const response = await route.fetch(),
      data = await response.json();
    // Simulate the normal published inventory after a repository is removed; no service config is modified.
    data.resources.repositories = data.resources.repositories.filter(
      (r: string) => r !== "studio",
    );
    await route.fulfill({ response, json: data });
  });
  await page.waitForResponse(
    (r) => r.url().includes("/api/state?") && r.status() === 200,
  );
  await expect(
    page.getByRole("button", { name: "Queue task", exact: true }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: /studio.*(removed|unavailable|no longer)/i }),
  ).toBeVisible();
  await message(page).press("Control+Enter");
  expect(writes).toEqual([]);
  await repo(page).selectOption("canvas");
  await expect(
    page.getByRole("button", { name: "Queue task", exact: true }),
  ).toBeEnabled();
});
test("a triaged revision draft returns to the original task, never a new task", async ({
  page,
  request,
}) => {
  const { b, writes } = await context(page, request, 7);
  const snapshot = await state(request),
    triage = snapshot.tasks.find(
      (t: { status: string }) => t.status === "triage",
    );
  expect(triage).toBeTruthy();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.locator('.kanban [data-task-id="' + triage.id + '"]').click();
  await page
    .getByRole("button", { name: "Revise in conversation", exact: true })
    .click();
  await message(page).fill("แก้ตามคำขอเดิมเท่านั้น");
  await visit(page, b);
  await message(page).fill("B is independent");
  await page.keyboard.press("Control+k");
  const picker = page.getByRole("dialog", {
    name: "Search workspace",
    exact: true,
  });
  await picker.getByRole("combobox").fill(triage.conversation);
  await picker
    .getByRole("option")
    .filter({ hasText: "Conversation" })
    .first()
    .click();
  await expect(
    page.getByRole("region", { name: "Revision target" }),
  ).toContainText(triage.title);
  await expect(message(page)).toHaveValue("แก้ตามคำขอเดิมเท่านั้น");
  await message(page).press("Control+Enter");
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    conversation: triage.conversation,
    task_id: triage.id,
    expected_revision: triage.revision,
    repo: triage.repo,
  });
});
