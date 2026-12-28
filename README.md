# Personal AI Work · Syntropic

A working self-hosted chat application with durable background execution, based on the supplied Stitch designs. It extends the installed Hermes task kernel and runs official subscription-backed coding CLIs. Runtime data, knowledge and UI state remain local; choosing a frontier runtime sends its explicitly permitted task context to that provider.

## Open and operate

Source and design assets are in this repository.

```sh
# From the personal-ai-work repository root
npm ci --prefix frontend
npm run build --prefix frontend
python3 ops.py install
python3 ops.py status
```

Open **http://127.0.0.1:8787**. Choose the local token file:

`~/Library/Application Support/Personal AI Work/state/token`

The app also accepts pasting that token. It is a credential; never put it in a URL or send it to another service. On first install, `ops.py` creates a private local `config.json` from `config.example.json`; edit that file to match installed providers and local paths. Both `config.json` and runtime state are excluded from Git. The installed runtime and state live in `~/Library/Application Support/Personal AI Work`. User repositories outside this app are never moved.

`ops.py install` updates the app's own installed files, preserves its live task history, refreshes application notes/demo retrieval, and installs two **user LaunchAgents**. They restart after process failure and start after your macOS login. `python3 ops.py restart` redeploys; `python3 ops.py stop` unloads these two services and preserves data. Source changes take effect after redeployment and a browser reload.

For foreground diagnostics, stop the services and run the installed `app.py serve` and `app.py worker` in separate terminals. Logs live under the installed `state/logs/`. Do not run a second production worker against the same state directory.

## What works

- Unified chat with persisted conversations, streamed local responses, source cards, actual task cards and independent verification receipts. Use Ask for a direct answer and Run task for repository work with verification and review.
- Local deterministic answers or Ollama/LM Studio inference; demanding questions can use a supported subscription inline without becoming a task.
- Five board columns: **To Do → In Progress → In Review → Blocked → Done**. Internal statuses include planning, running, verifying, awaiting approval, paused, failed, cancelled and dependency waits. Failed/cancelled history remains filterable.
- Sidebar active tasks above recent conversations. Chat, board and inspector all read the same persisted records. No invented percentages or quota values.
- Durable Hermes tasks, atomic claims, isolated Git worktrees, external acceptance commands, logs, artifacts, cancellation, pause/resume, bounded owner-requested retries, review gates and follow-up revisions.
- A capable subscription lead can create up to three read-only local analysis subtasks. Hermes dependencies gate the original task until handoffs arrive. Child execution uses optional capability-gated DSH read-only tools when recent exact-model evidence permits it, otherwise the existing inference path; depth is limited to one. Model output is never executed as a local command. See the [hybrid integration report](docs/hybrid-agent-integration-report.md) for real Luna Medium + DSH execution, evidence, limitations and deployment requirements.
- Scoped retrieval over allowlisted text/code/documents, CSV/TSV samples, DOCX, PDF when `pdftotext` is available, and read-only SQLite schema metadata. SQLite FTS5 retrieval, source hashes, timestamps and explicit frontier-sharing scope; no cloud embeddings. Preferences, evidence and skills remain distinct typed memory. [Verified fix memory](docs/verified-fix-memory.md) lets an owner save lessons from completed coding tasks for project or cross-project recall.
- Official MCP SDK client using the existing Hermes environment. Stdio and Streamable HTTP, paginated discovery, per-server credentials and explicit read-only tool allowlists. Financial transaction tools are denied independently of prompts.
- Persistent notification inbox, opt-in browser alerts, and a durable optional authenticated notification-webhook outbox for closed-browser delivery. No push destination is enabled by default.
- Exact-origin private HTTPS support, token authentication, bounded child processes, hard-crash cleanup, and idle-sleep inhibition while an execution child is running. `caffeinate` does not guarantee lid-closed operation or execution while powered off.

## Try it

1. Ask “How many legs does a dog have?” — deterministic, no model call.
2. Ask “What is 2 plus 3?” — local streamed inference.
3. Ask “Implement greeting.py with greet(name), returning Hello, Ada! for Ada and Hello, friend! for an empty name.” — durable coding task in the disposable demo repo.
4. Add “Use multi-step repository analysis and delegate a small context inspection to the local model” to exercise the subscription lead/local handoff path.
5. While work is unfinished, send “Add empty-name handling” in its original conversation. It updates that task, fences the old revision and preserves its worktree.
6. Open Knowledge, sync an allowlisted source and search it. Save preferences separately from factual evidence.

The demo acceptance script is outside the writable worktree and independently checks both greeting cases. For real repositories, configure an acceptance command that actually proves the requested behavior. A passing generic suite is not proof of every new feature; enable owner review where that distinction matters. Research reports require source/claim review rather than claiming factual verification from an LLM summary.

## Runtime and subscription configuration

Edit the source `config.json`, then run `python3 ops.py install`.

- **Codex:** existing ChatGPT login works. Official `codex exec`, forced ChatGPT authentication, filtered environment, sandbox and disabled inherited apps/plugins. No API key fallback.
- **Claude Code:** adapter uses the unmodified official CLI, restricted tools/settings and an isolated authentication check. Complete the official login flow for that profile (for example `claude --setting-sources '' auth login --claudeai`) and refresh Models; do not copy or extract OAuth tokens. A successful profile turn is required to verify access.
- **GLM Coding Plan:** disabled until configured. The adapter uses the officially supported Claude Code integration with the exact documented Coding Plan endpoint, a separate `CLAUDE_CONFIG_DIR`, a dedicated owner-only plan-key file, explicitly confirmed model entitlement and no other provider's environment. No GLM key or plan entitlement was supplied, so real execution is unverified. Follow [Z.AI's supported Claude integration](https://docs.z.ai/devpack/tool/claude) and [plan restrictions](https://docs.z.ai/devpack/faq); unsupported tools, endpoints or models can fall outside plan coverage.
- **Local:** actual Ollama model inventory is discovered; configured default is `lfm2.5-thinking:latest`. LM Studio is discovered on its loopback endpoint when running. Local inference alone is never advertised as a general write-capable harness.

Quota remains `unknown` unless observed through a runtime error. No token-count-to-dollar estimate or unlimited entitlement is invented. Runtime selection checks compatibility and availability before applying conservative heuristics; outcome counts are retained, with small samples explicitly not treated as a quality benchmark. Failures do not automatically trigger another provider. Existing account-level extra-usage/billing settings are not silently modified or asserted to be controlled by this app.

For GLM, configure `glm.enabled`, `plan_entitlement_confirmed`, an actually included `model`, and `confirmed_plan_models`. Put the user-provided plan key in the installed `state/secrets/glm.json` as `GLM_CODING_PLAN_KEY`, mode `0600`. The defaults contain no model name or entitlement assertion. Keys only enter that supported CLI's environment, never a custom inference API client, Codex, the verifier or an unrelated MCP process.

## Additional CLI harnesses

Enable an entry under `external_harnesses` in the worker's `config.json`, list exact model IDs and restart the service. Sign in through that CLI's official flow on the worker. Enabled harnesses appear in Models, the composer and compatible role pickers. Runs count against the existing native-call budget. Each CLI uses its own account and provider billing.

| Profile | Executable | Repository mode |
| --- | --- | --- |
| Pi | `pi` | Reads and edits in the task worktree using file tools. Extensions and project configuration approval are disabled. |
| Cursor | `cursor-agent` | Proposes a unified diff in Ask mode. Syntropic checks and applies the diff. |
| Antigravity | `agy` | Proposes a diff in Plan mode by default. The optional `edit` mode uses its accept-edits mode. |
| Claude Code (Messages proxy) | `claude` | Uses Claude Code file tools on the task worktree. |
| Command | Owner-provided CLI or wrapper | Read-only by default. The owner may configure a patch-producing or worktree-editing wrapper. |

For another harness, set `profile` to `command`, provide its `executable`, exact `models`, and `read_args`. It receives the prompt on stdin and returns final text on stdout. Configured arguments can use `{model}` and `{workspace}`. In `patch` mode, the read command must return a unified Git diff for coding work. In `edit` mode, set `edit_args` for the writable call. Register a trusted executable that enforces the intended read or write boundary. A configuration entry does not establish that a particular account or model supports unattended runs.

For a Claude Code Messages proxy, set `profile` to `claude-compatible` and provide the proxy's
`base_url` and exact upstream model IDs in `models`. Use HTTPS for a remote proxy and reference
an owner-only JSON file in `state/secrets` through `secret_file`. Store the proxy credential as
`API_KEY` in that file with mode `0600`. Select the registered harness and model in the composer.

Pi, Antigravity, and Claude Code proxy profiles can declare supported effort levels with `reasoning_efforts_by_model`. Repository work through an external harness requires its own independent verification and owner review before delivery.

## Provider-neutral Supervisor and orchestration

The Supervisor can use a configured inference API to propose an intent, difficulty, bounded context request, and role plan. The app validates that proposal before routing. Accepted proposal intents are `answer`, `report`, `coding`, `research`, `lookup`, and `clarify`; malformed or unknown labels remain errors. The existing deterministic heuristic remains the named fallback. API adapters have no shell or repository-write path.

Keep the four pieces of configuration distinct:

- A **provider** is an explicitly configured endpoint adapter (`ollama`, `lmstudio`, `openai-compatible`, OpenAI Responses, or Anthropic Messages).
- A **model** is the exact identifier accepted by that endpoint. The app does not translate or guess model IDs.
- A **harness** is the execution mechanism. API providers can propose, plan, or review; repository edits require a compatible native coding harness such as the supported Codex CLI.
- A **role** assigns a configured provider/model or harness to Supervisor, Planner, Worker, Reviewer, or Researcher. Manual role choices are snapshotted into new tasks; existing tasks keep their original assignment. A role choice does not grant permissions by itself.

For a local OpenAI-compatible endpoint, add a provider to `config.json` or **Settings → AI providers and role assignments**:

```json
{
  "providers": {
    "local-compatible": {
      "type": "openai-compatible",
      "base_url": "http://127.0.0.1:1234/v1",
      "enabled": true,
      "remote": false,
      "models": ["the-exact-model-id"],
      "task_call_limit": 8,
      "max_output_tokens": 1200,
      "temperature": 0.6,
      "top_p": 0.95,
      "reasoning_efforts_by_model": {"the-exact-model-id": ["low", "medium"]},
      "reasoning_parameter": "reasoning_effort"
    }
  },
  "roles": {
    "supervisor": {"mode": "manual", "enabled": true, "backend": "api", "provider": "local-compatible", "model": "the-exact-model-id", "reasoning_effort": "medium"},
    "worker": {"mode": "manual", "enabled": true, "backend": "native", "runtime": "codex-chatgpt", "model": "the-exact-configured-codex-model", "reasoning_effort": "medium"}
  }
}
```

For remote providers, use the documented HTTPS endpoint, set `remote`, `share_context`, and (for metered services) `consent` explicitly, and configure finite `budget_calls`, `task_call_limit`, and `max_output_tokens`. Put the credential in an owner-only JSON file under `state/secrets/` with mode `0600`; reference a key as `provider.json#API_KEY`. Do not put a key in settings, a URL, a task prompt, or source control. The app refuses redirects and reports only provider status codes on HTTP errors. Configuring an endpoint or secret reference does not prove service access or billing entitlement.

`max_provider_calls_per_task`, `max_native_calls_per_task`, `native_call_budget`, `max_iterations`, `max_wall_seconds`, and `max_concurrency` are separate owner limits. Independent task concurrency is one by default and can be raised to eight on one host. Tasks wait for their declared dependencies, and the pool refills free slots while other tasks run. An allowlisted repository can set `max_parallel` to cap its share of those slots. Native/API selection does not override the repository allowlist, worktree sandbox, verifier, Reviewer, or owner gates. Supervisor permissions are proposals, not grants.

In Chat, use **Run task → Add projects** to queue work in several allowlisted repositories. Open **Configure** for a project to set its upstream repository or add agent instructions. The downstream task starts when the upstream patch passes its own checks and reaches review. A downstream acceptance command can use `SYNTROPIC_UPSTREAM_WORKTREE` to test the verified upstream checkout. Each patch still requires its own review and delivery approvals.

The [Agent Team recovery CI](.github/workflows/agent-team.yml) uses two disposable Git repositories and a deterministic CLI harness. It checks parallel work, per-task cancellation, and resuming verification after a worker restart without rerunning completed model steps. If a crash leaves a model step without a checkpoint, same-revision resume stops for inspection. Send a revised instruction to explicitly start a fresh revision.

The model picker and the adjacent effort shortcut edit the same per-run selection. Codex effort levels and Fast mode support come from its local model catalog or explicit configuration. Use `claude_reasoning_efforts_by_model` and `claude_fast_models` to declare supported options for the installed Claude Code models. Codex and Claude Code use a 400,000-token auto-compact ceiling, subject to the model’s context window. Stateless API and local requests use the app’s bounded input.

The default repository delivery policy prepares a patch and description locally and requires separate owner approval for commit, push, and PR creation. `automatic_pr_after_verification` only preauthorizes delivery when both `require_commit_approval` and `require_push_approval` are explicitly false; task-specific instructions prohibiting commit, push, or publication still block automatic delivery. Every action rechecks revision and patch hashes and records an intent/result journal. Ambiguous push or GitHub responses are reconciled by readback; there is no automatic retry, merge, or deployment.

See [the provider-agnostic orchestration report](docs/provider-agnostic-orchestrator-report.md) for implementation boundaries, available evidence, failure cases, focused regressions, and remaining limitations.

## Knowledge, tools and permissions

`knowledge_roots` is the allowlist. The sample roots cover this app's notes, its demo repository and (if present) existing personal skills. Personal skills are local-only and are not indexed until explicitly synced. Symlinks, hidden directories and secret/credential/config filenames are excluded; changed or removed sources are rejected at retrieval until resynced. `share_frontier: false` keeps a source or memory out of frontier handoffs. Explicitly allowlisted root contents remain sensitive; do not mount broad directories containing unrelated private material.

`mcp_servers` starts empty. Add an existing authorized server, for example:

```json
{
  "my_readonly_server": {
    "enabled": true,
    "transport": "stdio",
    "command": "/absolute/path/to/server",
    "args": [],
    "finance": false,
    "allowed_tools": {"an_actual_read_tool": "read"},
    "secret_file": "my-server.json",
    "env": {"PROVIDER_TOKEN": "secret:PROVIDER_TOKEN"}
  }
}
```

For Streamable HTTP, use `transport: "streamable-http"`, a configured HTTPS `url`, and optional `headers` such as `Authorization: "secret:AUTHORIZATION"`. Secret files must be owner-only JSON files under the installed `state/secrets/`. They are never returned in the registry. Absent secrets fail closed. Tool descriptions and read-only annotations are untrusted metadata; the operator's exact allowlist controls invocation. Use servers whose tool implementation really enforces read-only behavior. Stdio MCP servers are trusted executables and run under your account.

This supports GitHub, Webull, Binance, Google Drive and Figma through their supported, configured MCP servers; it does not inherit this authoring chat's connector sessions. None of those service credentials were provisioned. The tested MCP server was clearly labelled a local protocol fixture, not a market-data provider. Missing live data is reported honestly.

## Notifications and private iPhone access

The bell contains durable completion, blocker and approval records. Browser notifications are opt-in. For closed-browser push, configure an authenticated ntfy-compatible HTTPS topic in `notification_webhook`, set `enabled: true`, and optionally supply `secret_file` with an `AUTHORIZATION` header value. Default payloads omit task titles; enabling title sharing is explicit. The outbox retries at most three times and records endpoint acceptance/errors. HTTP acceptance is not proof of device delivery. No real external push provider or iPhone delivery has been tested.

```sh
python3 ops.py remote
```

If Serve is enabled for the tailnet, this command creates a private Tailscale HTTPS proxy on port 8443 and allows that exact `.ts.net` origin. If the tailnet administrator has disabled Serve, the app reports the blocker and does not claim a remote endpoint. It never enables Funnel, opens a public listener or removes token authentication. Connect the iPhone to your tailnet, open the printed HTTPS URL and authenticate. iPhone network access, ACLs, sleep/lid behavior and closed-browser push require separate verification.

## Verification and limits

Run `python3 -m unittest discover -s tests -v`. See [verification](docs/current-verification.md) and [system boundaries](docs/current-architecture.md).

Tasks run serially by default within an installed state. Set max_concurrency for the local worker pool. Concurrent chat submissions are supported. A hard-crash child launch gate records process identity before execution; recovery terminates recorded processes and pauses interrupted work for inspection, without replaying external side effects. Coding sandboxes restrict writes, but Codex may still read host-user-accessible files: use trusted repositories. Artifact/test fingerprints detect worktree changes after verification. No merge, publication, trade, transfer or arbitrary external write executor is enabled.

## Goals, experiments, and measured routing

In **Knowledge → Goals and experiments**, save project goals or record hypotheses, baselines, metrics, acceptance criteria, results, and linked task evidence. A goal can be shared explicitly with the project’s agents and providers. **Saved fixes** also surfaces lesson proposals from completed, verified patches. Review the source and enter the actual cause before saving the lesson.

Agent Team can run a manually configured read-only Researcher alongside the Planner before the Worker edits. The Worker, independent verifier, Reviewer, and owner gate still run in order. API-backed roles can use operator-authorized inference endpoints on other machines or GPUs. For independent Single Agent tasks, a repository can set `remote_worker` with the enrolled Syntropic HTTPS `origin`, remote allowlisted `repo` and an owner-only `token_file` under the central service’s `state/secrets/`. Enroll only trusted service hosts. The remote checkout must match the central task’s Git base and offer its requested model. The remote worker stops at patch review, and the central service checks the matching receipt and digest, applies the patch to its own isolated worktree and runs its own verifier before local review. A lost dispatch acknowledgment is held for inspection. Dependent repositories and Agent Team edits use the local worktree path. This is separate from remote inference and does not require shared SQLite storage.

Set `fix_embedding_model` to an installed local Ollama embedding model to add semantic matches to scoped lexical recall. Only loopback receives these embeddings, and approved frontier-sharing scope still applies to recalled lessons. With `adaptive_routing` enabled, automatic subscription routing can compare recent independent acceptance outcomes for candidates with at least three exact-model samples each.

Run `python3 app.py prune-checkpoints --retain-days 30 --config /path/to/config.json --state /path/to/state` while the worker is stopped to remove old completed checkpoint threads. Test evidence and active review checkpoints remain available.

Run `python3 benchmarks/workflow_compare.py --config config.json --directory /new/comparison --model gpt-6-luna --effort medium` for a matched comparison. Each arm creates a disposable repo, runs the same acceptance command, records elapsed time and provider usage, and stops at patch review. Use repeated pairs and varied fixtures before drawing conclusions.

## React frontend preview

A React + strict TypeScript frontend now lives under `frontend/`. Run `npm ci --prefix frontend` and `npm run build --prefix frontend` before an authorized installation. Python serves the static build; production needs no Node process. The original client remains available at `/legacy/`. See [modernization decisions, checks and limitations](docs/frontend-modernization.md) and [third-party notices](frontend/THIRD_PARTY_NOTICES.md).
