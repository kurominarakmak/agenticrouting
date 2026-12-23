# Workspace UI: local, disposable verification

The browser suite writes tasks, notes and workspace settings. **Do not point it at an operator installation.** Its Playwright config only accepts the generated, loopback-only service receipt from this launcher. No system service, production config, account, Git remote, or API credential is required.

## Prepare once

Use a fresh checkout of this branch, Node with npm, modern Python (tested on 3.12), Git, a Chromium browser, and a local copy of the approved Hermes source. The Hermes revision from `config.example.json` must be `9adc6071904dba099b667700f3ec177b3fb95eca` and is checked again by the app before startup.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-ui-fixture.txt
npm ci --prefix frontend
(cd frontend && npx playwright install chromium)
```

If the distribution already supplies Chromium, pass `--browser /absolute/path/to/chromium` in place of the last install step. Dependency/browser installation may require network; the verification itself uses the local backend and a local stdio MCP service. The native CLI and project/test data are deterministic fixtures, not paid model runs.

## Run

```sh
.venv/bin/python tools/check_workspace_ui.py --hermes /absolute/path/to/pinned/hermes-agent
# Optional: append --report /new/path/check.json for a short machine-readable receipt.
```

The launcher builds the production bundle (including strict TypeScript checking), runs component tests, stages tracked runtime sources and generated assets, then creates a fresh HOME, token, database, eight disposable local Git repositories (including two used by the worker journeys) and an external verifier. It serves the production app on a random loopback port and starts the real worker. It checks every discovered browser case against the declared plan and rejects any skipped, unexpected, flaky or missing test. It tests the React and legacy entry points, authentication, theme and mobile navigation, chat, persisted task/event/delivery evidence, knowledge, provider inventory, settings, notifications and allowlisted read-only MCP discovery/call. Raw runtime data is not stored in the report; temporary state is removed when the process exits. `npm test` alone intentionally refuses to target a live service. No arbitrary tool, provider, push, merge or deployment is authorized by these checks.

For a short-lived manual review of the same backend and fixtures instead:

```sh
.venv/bin/python tools/check_workspace_ui.py --hermes /absolute/path/to/pinned/hermes-agent --serve-seconds 600
```

The launcher prints the loopback address and location of the temporary token file. Open that address and use the temporary token; stop the launcher to discard the entire fixture. The fixture is not a shared or public demo. These checks do not certify real subscription/provider access, physical phone Safari/WebKit behavior, OS notification delivery, financial actions, or production readiness for a particular installation.

## Interaction references

The UI uses original React components, the repository’s existing [licensed primitives](THIRD_PARTY_NOTICES.md), and its own local fonts. [Open UI’s anchored Linear action-picker study](https://github.com/21ar/open-ui/blob/main/guides/references/1379141033/DESIGN.md) informed keyboard, focus restoration and sheet behavior; [the model-intensity study](https://github.com/21ar/open-ui/blob/main/guides/references/1226705455/DESIGN.md) informed the discrete capability-driven effort chooser. [Linear’s interface hierarchy](https://linear.app/now/how-we-redesigned-the-linear-ui) and the [Xesis session layout](https://xesisagent.pages.dev/#session) informed restrained chrome and the conversation-to-context relationship. No artwork, templates, or code were imported from these references.
