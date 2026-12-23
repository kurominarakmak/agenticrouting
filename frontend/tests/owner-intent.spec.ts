import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim();
const headers = { Authorization: "Bearer " + token };
test("owner action identifies the viewed evidence and offers read-only recovery after conflict", async ({
  page,
  request,
}) => {
  const state = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  const task = state.tasks.find(
    (t: { status: string; delivery?: { patch_available: boolean } }) =>
      t.status === "review" && t.delivery?.patch_available,
  );
  expect(task).toBeTruthy();
  const submitted: Record<string, unknown>[] = [];
  // The UI-only conflict seam never forwards this write to any server. Real guarded HTTP is independently unit/integration tested.
  await page.route("**/api/task/action", async (route) => {
    submitted.push(route.request().postDataJSON());
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      json: {
        error:
          "This review has changed. Refresh current evidence before deciding.",
      },
    });
  });
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.goto(target.url + "#/tasks");
  await page.locator('.kanban [data-task-id="' + task.id + '"]').click();
  const inspector = page.getByRole("dialog", {
    name: "Task inspector",
    exact: true,
  });
  const accept = inspector.getByRole("button", {
    name: "Accept verified changes",
    exact: true,
  });
  await expect(accept).toBeEnabled();
  await accept.click();
  await expect.poll(() => submitted.length).toBe(1);
  expect(submitted[0]).toMatchObject({
    action: "accept_review",
    task_id: task.id,
    conversation: task.conversation,
    expected_revision: task.revision,
    expected_patch_sha256: task.delivery.patch_sha256,
  });
  const restore = inspector.getByRole("button", {
    name: "Refresh current review",
    exact: true,
  });
  await expect(restore).toBeVisible();
  await expect(accept).toBeDisabled();
  await expect(
    inspector.getByRole("group", {
      name: "Verified change summary",
      exact: true,
    }),
  ).toHaveCount(0);
  await restore.click();
  await expect(accept).toBeEnabled();
  await expect(
    inspector.getByRole("group", {
      name: "Verified change summary",
      exact: true,
    }),
  ).toBeVisible();
  expect(submitted).toHaveLength(1);
  const fresh = await (
    await request.get(target.origin + "/api/state", { headers })
  ).json();
  expect(fresh.tasks.find((t: { id: string }) => t.id === task.id).status).toBe(
    "review",
  );
});
