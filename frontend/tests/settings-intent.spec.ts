import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim(),
  headers = { Authorization: "Bearer " + token };
test("even before the next poll, stale explicit settings save leaves the other operator's actual edit intact", async ({
  page,
  request,
}) => {
  const get = async () =>
    (
      await (
        await request.get(target.origin + "/api/state", { headers })
      ).json()
    ).settings;
  const update = (value: number, revision: number) =>
    request.post(target.origin + "/api/settings", {
      headers,
      data: {
        orchestration: { policy: { native_call_budget: value } },
        expected_orchestration_revision: revision,
      },
    });
  const initial = await get(),
    original = initial.orchestration.policy.native_call_budget;
  // On the unguarded service, never attempt a stale configuration mutation.
  expect(Number.isSafeInteger(initial.orchestration_revision)).toBe(true);
  const other = original === 17 ? 18 : 17,
    mine = other + 1;
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.goto(target.url + "#/models");
  await page
    .getByRole("button", { name: "Provider settings", exact: true })
    .click();
  const field = page.getByRole("spinbutton", {
    name: "Native calls total",
    exact: true,
  });
  await field.fill(String(mine));
  let hold = true,
    finish!: () => void;
  const release = new Promise<void>((r) => (finish = r));
  await page.route("**/api/state?**", async (r) => {
    if (hold) await release;
    await r.continue().catch(() => {});
  });
  const posts: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/settings" && r.method() === "POST")
      posts.push(r.postDataJSON());
  });
  try {
    expect((await update(other, initial.orchestration_revision)).ok()).toBe(
      true,
    );
    const response = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/settings" &&
        r.request().method() === "POST",
    );
    await page
      .getByRole("button", {
        name: "Save provider and orchestration settings",
        exact: true,
      })
      .click();
    expect((await response).status()).toBe(409);
    expect(posts).toHaveLength(1);
    expect(posts[0].expected_orchestration_revision).toBe(
      initial.orchestration_revision,
    );
    expect((await get()).orchestration.policy.native_call_budget).toBe(other);
    await expect(field).toHaveValue(String(mine));
    hold = false;
    finish();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /configuration changed.*editing/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: "Save provider and orchestration settings",
        exact: true,
      }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Discard unsaved changes", exact: true })
      .click();
    await expect(field).toHaveValue(String(other));
    expect(posts).toHaveLength(1);
  } finally {
    hold = false;
    finish();
    const current = await get();
    expect((await update(original, current.orchestration_revision)).ok()).toBe(
      true,
    );
  }
});
