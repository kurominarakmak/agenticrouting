import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim(),
  headers = { Authorization: "Bearer " + token },
  id = "list-editor-fixture";
for (const width of [390, 1440]) {
  test(
    "declared efforts belong to their specific model, not the first model in the list at " +
      width,
    async ({ page, request }) => {
      const read = async () =>
        (
          await (
            await request.get(target.origin + "/api/state", { headers })
          ).json()
        ).settings;
      const before = await read(),
        stored = before.orchestration.providers[id],
        { credential_configured: _public, ...original } = stored;
      const names = ["fixture-alpha", "fixture-beta"];
      const sample = {
        ...original,
        enabled: false,
        remote: false,
        models: names,
        reasoning_parameter: "reasoning_effort",
        reasoning_efforts_by_model: {
          [names[0]]: ["low"],
          [names[1]]: ["high", "max"],
        },
      };
      const prepare = await request.post(target.origin + "/api/settings", {
        headers,
        data: {
          expected_orchestration_revision: before.orchestration_revision,
          orchestration: { providers: { [id]: sample } },
        },
      });
      expect(prepare.status()).toBe(200);
      const traffic: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST") traffic.push(new URL(r.url()).pathname);
      });
      try {
        await page.addInitScript(
          (t) => sessionStorage.setItem("pawToken", t),
          token,
        );
        await page.setViewportSize({ width, height: 850 });
        const open = async () => {
          await page.goto(target.url + "#/models");
          await page
            .getByRole("button", { name: "Provider settings", exact: true })
            .click();
        };
        await open();
        const form = page.getByRole("form", {
            name: "AI provider and agent settings",
            exact: true,
          }),
          select = form.getByRole("combobox", {
            name: id + " model for reasoning efforts",
            exact: true,
          }),
          effort = form.getByRole("textbox", {
            name: id + " reasoning efforts",
            exact: true,
          });
        await expect(select).toHaveValue(names[0], { timeout: 1800 });
        await expect(effort).toHaveValue("low");
        await select.selectOption(names[1]);
        await expect(effort).toHaveValue("high, max");
        await effort.fill("");
        await effort.pressSequentially("medium, high");
        await select.selectOption(names[0]);
        await expect(effort).toHaveValue("low");
        await select.selectOption(names[1]);
        await expect(effort).toHaveValue("medium, high");
        expect(traffic).toEqual([]);
        const save = page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === "/api/settings" &&
            r.request().method() === "POST",
        );
        await form
          .getByRole("button", {
            name: "Save provider and orchestration settings",
            exact: true,
          })
          .click();
        expect((await save).status()).toBe(200);
        const actual = await read();
        expect(actual.orchestration.providers[id]).toMatchObject({
          enabled: false,
          remote: false,
          models: names,
          reasoning_efforts_by_model: {
            [names[0]]: ["low"],
            [names[1]]: ["medium", "high"],
          },
        });
        for (const key of [
          "roles",
          "pr_policy",
          "provider_priority",
          "excluded_providers",
        ])
          expect(actual.orchestration[key]).toEqual(before.orchestration[key]);
        await page.reload();
        await open();
        await select.selectOption(names[1]);
        await expect(effort).toHaveValue("medium, high");
        expect(traffic).toEqual(["/api/settings"]);
      } finally {
        const now = await read();
        const restore = {
          ...original,
          reasoning_efforts_by_model: original.reasoning_efforts_by_model ?? {},
          reasoning_parameter:
            original.reasoning_parameter ?? "reasoning_effort",
        };
        expect(
          (
            await request.post(target.origin + "/api/settings", {
              headers,
              data: {
                expected_orchestration_revision: now.orchestration_revision,
                orchestration: { providers: { [id]: restore } },
              },
            })
          ).status(),
        ).toBe(200);
      }
    },
  );
}
test("the phone's native remote-provider checkbox stays physically beside its label without changing consent", async ({
  page,
}) => {
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.setViewportSize({ width: 390, height: 844 });
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(new URL(r.url()).pathname);
  });
  await page.goto(target.url + "#/models");
  await page
    .getByRole("button", { name: "Provider settings", exact: true })
    .click();
  const card = page
    .locator(".provider-editor")
    .filter({ has: page.getByText(id, { exact: true }) });
  const field = card.getByRole("checkbox", { name: /remote provider/i });
  await expect(field).not.toBeChecked();
  const geometry = await field.evaluate((input) => {
    const label = input.closest("label")!,
      node = [...label.childNodes].find(
        (x) =>
          x.nodeType === Node.TEXT_NODE &&
          x.textContent?.toLowerCase().includes("remote provider"),
      )!;
    const range = document.createRange();
    range.selectNodeContents(node);
    const text = range.getClientRects()[0],
      box = input.getBoundingClientRect();
    return {
      gap: text.left - box.right,
      overlap: Math.min(box.bottom, text.bottom) - Math.max(box.top, text.top),
    };
  });
  expect(geometry.gap).toBeGreaterThanOrEqual(0);
  expect(geometry.gap).toBeLessThanOrEqual(17);
  expect(geometry.overlap).toBeGreaterThan(0);
  expect(writes).toEqual([]);
});

test("a configured CLI is selectable in Ask and a read-only CLI is kept out of coding", async ({
  page,
}) => {
  await page.addInitScript(
    (key) => sessionStorage.setItem("pawToken", key),
    token,
  );
  await page.goto(target.url);
  await expect(
    page.getByRole("button", { name: "Notifications", exact: true }),
  ).toBeVisible();
  const picker = page.getByLabel("Model and effort", { exact: true });
  await picker.click();
  const runtime = page.getByRole("combobox", { name: "Routing mode" });
  await runtime.selectOption("fixture-cli");
  await page.keyboard.press("Escape");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Explain the fixture contract.");
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page.getByText("Configured fixture harness answered.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Run task", exact: true }).click();
  await picker.click();
  await expect(runtime.locator("option[value='fixture-cli']")).toHaveCount(0);
});
