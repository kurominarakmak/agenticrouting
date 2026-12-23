import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim(),
  headers = { Authorization: "Bearer " + token };
test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
});
async function providers(page: Page) {
  await page
    .getByRole("button", { name: "Models / Harnesses", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Provider settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Provider adapters", exact: true }),
  ).toBeVisible();
}
test("keyboard can reach current workspace content before every history item without changing view history", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.goto(target.url + "#/tasks");
  await expect(page.locator(".kanban").first()).toBeVisible();
  const before = page.url();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", {
    name: "Skip to workspace content",
    exact: true,
  });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  expect(page.url()).toBe(before);
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() =>
      document.querySelector("main")!.contains(document.activeElement),
    ),
  ).toBe(true);
  expect(writes).toEqual([]);
});
test("unsaved operator policy survives checking Models and is discarded only by explicit choice", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.goto(target.url + "#/models");
  await providers(page);
  const field = page.getByRole("spinbutton", {
    name: "Native calls total",
    exact: true,
  });
  const saved = Number(await field.inputValue()),
    edited = saved === 0 ? 1 : saved - 1;
  await field.fill(String(edited));
  await expect(
    page.getByText("Unsaved changes", { exact: true }),
  ).toBeVisible();
  await providers(page);
  await expect(field).toHaveValue(String(edited));
  await expect(
    page.getByText("Unsaved changes", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Discard unsaved changes", exact: true })
    .click();
  await expect(field).toHaveValue(String(saved));
  await expect(
    page.getByRole("button", {
      name: "Save provider and orchestration settings",
      exact: true,
    }),
  ).toBeDisabled();
  expect(writes).toEqual([]);
});
test("changed server settings never silently erase or overwrite an operator's unsaved policy", async ({
  page,
  request,
}) => {
  const state = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  const policy = state.settings.orchestration.policy,
    changedWall = policy.max_wall_seconds === 150 ? 151 : 150;
  const change = (seconds: number) =>
    request.post(target.origin + "/api/settings", {
      headers,
      data: { orchestration: { policy: { max_wall_seconds: seconds } } },
    });
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.goto(target.url + "#/models");
  await providers(page);
  const total = page.getByRole("spinbutton", {
      name: "Native calls total",
      exact: true,
    }),
    edited =
      policy.native_call_budget === 0 ? 1 : policy.native_call_budget - 1;
  await total.fill(String(edited));
  try {
    // A separate normal operator edit on this disposable fixture; the browser must not autosave.
    expect((await change(changedWall)).status()).toBe(200);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /configuration changed.*editing/i }),
    ).toBeVisible();
    await expect(total).toHaveValue(String(edited));
    await expect(
      page.getByRole("button", {
        name: "Save provider and orchestration settings",
        exact: true,
      }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Discard unsaved changes", exact: true })
      .click();
    await expect(total).toHaveValue(String(policy.native_call_budget));
    await expect(
      page.getByRole("spinbutton", { name: "Task wall clock seconds", exact: true }),
    ).toHaveValue(String(changedWall));
    expect(writes).toEqual([]);
  } finally {
    expect((await change(policy.max_wall_seconds)).status()).toBe(200);
  }
});
test("cold workspace preferences say loading rather than displaying an unchecked saved value", async ({
  page,
}) => {
  let release!: () => void, hit!: () => void;
  const wait = new Promise<void>((r) => (release = r)),
    started = new Promise<void>((r) => (hit = r));
  await page.route(
    "**/api/state?**",
    async (route) => {
      const response = await route.fetch();
      hit();
      await wait;
      await route.fulfill({ response }).catch(() => {});
    },
    { times: 1 },
  );
  try {
    await page.goto(target.url + "#/settings");
    await started;
    const pref = page.getByRole("region", {
      name: "Workspace preferences",
      exact: true,
    });
    await expect(pref.getByRole("status")).toContainText(
      /loading workspace preferences/i,
    );
    await expect(pref.getByRole("checkbox")).toHaveCount(0);
    release();
    await expect(pref.getByRole("checkbox")).toBeEnabled();
  } finally {
    release();
  }
});
test("review conflict and its read-only refresh keep keyboard focus on safe visible controls", async ({
  page,
  request,
}) => {
  const s = await (
      await request.get(target.origin + "/api/state", { headers })
    ).json(),
    t = s.tasks.find(
      (i: { status: string; delivery?: { patch_available: boolean } }) =>
        i.status === "review" && i.delivery?.patch_available,
    );
  expect(t).toBeTruthy();
  let attempts = 0;
  await page.route("**/api/task/action", async (r) => {
    attempts++;
    await r.fulfill({
      status: 409,
      contentType: "application/json",
      json: { error: "The evidence changed." },
    });
  });
  await page.goto(target.url + "#/tasks");
  await page.locator('.kanban [data-task-id="' + t.id + '"]').click();
  const dialog = page.getByRole("dialog", {
      name: "Task inspector",
      exact: true,
    }),
    accept = dialog.getByRole("button", {
      name: "Accept verified changes",
      exact: true,
    });
  await expect(accept).toBeEnabled();
  await accept.focus();
  await page.keyboard.press("Enter");
  const recover = dialog.getByRole("button", {
    name: "Refresh current review",
    exact: true,
  });
  await expect(recover).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("group", { name: "Verified change summary", exact: true }),
  ).toBeFocused();
  await expect(accept).not.toBeFocused();
  expect(attempts).toBe(1);
});
