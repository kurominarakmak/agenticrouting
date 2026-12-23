import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureTarget } from "../fixtureTarget";
const target = fixtureTarget(),
  token = readFileSync(target.tokenFile, "utf8").trim(),
  headers = { Authorization: "Bearer " + token },
  id = "list-editor-fixture";
for (const width of [390, 1440]) {
  test(
    "individual keystrokes preserve exact provider IDs and guarded save/readback at " +
      width,
    async ({ page, request }) => {
      const getSettings = async () =>
        (
          await (
            await request.get(target.origin + "/api/state", { headers })
          ).json()
        ).settings;
      const before = await getSettings(),
        modelIds = ["sample-one", "sample-two"],
        efforts = ["low", "high"],
        priority = ["codex-chatgpt", "claude-subscription"],
        excludes = [id, "dsh-local"];
      const prior = before.orchestration.providers[id];
      expect(prior.enabled).toBe(false);
      expect(prior.remote).toBe(false);
      const posts: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST") posts.push(new URL(r.url()).pathname);
      });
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
      });
      const fields: [string, string[]][] = [
        [id + " model IDs", modelIds],
        [id + " reasoning efforts", efforts],
        ["Provider priority", priority],
        ["Provider exclusions", excludes],
      ];
      let saved = false;
      try {
        for (const [label, values] of fields) {
          const input = form.getByRole("textbox", { name: label, exact: true });
          await input.fill("");
          await input.pressSequentially(values[0]);
          await input.press(",");
          await expect(input).toHaveValue(values[0] + ",", { timeout: 1200 });
          await input.press("Space");
          await input.pressSequentially(values[1]);
          await expect(input).toHaveValue(values.join(", "));
        }
        const last = form.getByRole("textbox", {
          name: "Provider exclusions",
          exact: true,
        });
        await expect(last).toBeFocused();
        const read = page.waitForResponse(
          (r) => new URL(r.url()).pathname === "/api/state" && r.ok(),
        );
        await (await read).finished();
        await expect(last).toHaveValue(excludes.join(", "));
        const confirm = page.waitForResponse(
          (r) =>
            new URL(r.url()).pathname === "/api/settings" &&
            r.request().method() === "POST",
        );
        if (width === 1440) await last.press("Enter");
        else
          await form
            .getByRole("button", {
              name: "Save provider and orchestration settings",
              exact: true,
            })
            .click();
        const receipt = await confirm;
        expect(receipt.status()).toBe(200);
        saved = true;
        expect(
          receipt.request().postDataJSON().expected_orchestration_revision,
        ).toBe(before.orchestration_revision);
        const recorded = await getSettings();
        expect(recorded.orchestration).toMatchObject({
          providers: {
            [id]: {
              enabled: false,
              remote: false,
              models: modelIds,
              reasoning_efforts_by_model: { [modelIds[0]]: efforts },
            },
          },
          provider_priority: priority,
          excluded_providers: excludes,
        });
        expect(recorded.orchestration_revision).toBeGreaterThan(
          before.orchestration_revision,
        );
        await page.reload();
        await page
          .getByText("AI provider and agent settings", { exact: true })
          .count();
        // Reopen the real shortcut after full reload; do not rely on old component input state.
        await open();
        for (const [label, values] of fields)
          await expect(
            form.getByRole("textbox", { name: label, exact: true }),
          ).toHaveValue(values.join(", "));
        expect(posts).toEqual(["/api/settings"]);
      } finally {
        if (saved) {
          const actual = await getSettings();
          const { credential_configured: _readback, ...restore } = prior;
          const result = await request.post(target.origin + "/api/settings", {
            headers,
            data: {
              expected_orchestration_revision: actual.orchestration_revision,
              orchestration: {
                providers: {
                  [id]: {
                    ...restore,
                    reasoning_efforts_by_model:
                      restore.reasoning_efforts_by_model ?? {},
                  },
                },
                provider_priority: before.orchestration.provider_priority,
                excluded_providers: before.orchestration.excluded_providers,
              },
            },
          });
          expect(result.status()).toBe(200);
        }
      }
    },
  );
}
