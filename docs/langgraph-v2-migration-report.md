# Syntropic V2 LangGraph migration

V2 is in the separate `v2/langgraph-orchestrator` worktree. V1 remains on `main` at `fb7bbe9a64ab65fc95310a847012997c6f1e1412`. V1 had a clean source tree at the branch point. Its ignored config, credentials, databases, models, generated reports, and worktrees stayed in place.

## Workflow and ownership

V1 used a loop inside `app.execute` to run a worker, verifier, and reviewer. V2 replaces that loop with conditional edges in `graph_engine.py`. The application node handlers still call the existing harness, verifier, artifact, and Git delivery adapters.

| Workflow | Nodes |
| --- | --- |
| Single Agent | Resolve project → Worker → Verify → Decide → Prepare → Delivery policy → Approval if required → Finish |
| Agent Team | Resolve project → Planner → Worker → Verify → Reviewer on verifier success → Decide |
| Correction | Reviewer findings return to Worker. Failed verification returns to Planner in Team mode. Both paths return to verification and stop at the iteration, no-progress, call, or wall-clock limit. |
| Answer | Resolve conversation and scoped evidence → Selected agent → Validate answer |
| Local Agent | Resolve configured DSH model → Existing scoped DSH adapter → Validate tool evidence and hand off for owner review |

Hermes remains the dispatcher and task history store. It allocates task IDs, claims queued work, supplies the user-facing task lifecycle, and keeps historical messages and events. LangGraph owns branching and correction for new manual tasks. Explicit Auto and old API clients can still use V1 routing and create its read-only delegated child tasks for compatibility. This compatibility path retains Hermes dependencies. It is the remaining V1 orchestration surface.

Each task revision has a SQLite checkpoint thread named `task_id:revision`. Checkpoints persist synchronously in the private V2 state directory. LangSmith tracing is disabled for graph calls. A new revision gets a separate thread. Nodes check the live revision and cancel/pause state. Normal worker recovery reaps recorded native processes and blocks interrupted tasks for the owner to resume. When the verifier was the interrupted node, it restarts from the checkpoint and the completed Worker stays completed. A native invocation interrupted before its checkpoint may run again on explicit retry, subject to the existing budgets. There is no exactly-once guarantee for inference.

PR preparation checks current files against the verifier receipt under the revision lock. The existing journal and GitHub readback reconcile delivery effects on retry. Explicit per-repository preauthorization is checked by the delivery node. Otherwise the owner uses the separate commit, push, and PR controls. The graph interrupts for local owner acceptance when policy requires it. An authenticated approval requeues the same thread and resumes it through `Command`. Published work remains in review. Merge and deploy are outside the workflow.

## Models, history, and UI

Chat defaults to Single Agent with a manually selected harness. Agent Team uses manual Planner and Reviewer selections saved in Settings. Native choices reuse Codex, Claude Code, and authorized GLM configuration. Answer also accepts an exact registered API endpoint and model, including compatible local and commercial adapters. DSH uses the configured model, scoped tools, and evidence checks. Native repo writes require a native harness. No provider substitution occurs in manual mode. Owner exclusions and request budgets are enforced at execution as well as routing.

The repository allowlist doubles as a project registry. Each entry can list exact aliases such as `"aliases": ["capstone"]`. API submissions can use the canonical ID or an alias. Chat offers the canonical repository list and a Match project in message option that requires a single registered name or alias to appear in the request. A new conversation can receive recent same-project facts from current passing receipts after workspace hash checks. Fact packets carry task ID, revision, changed paths, verifier status, and case count when available. Existing owner memory and knowledge retrieval remain separate from checkpoints. Graph state records execution progress, not personal memory. Ambiguous or missing aliases require an explicit repository selection.

React keeps the existing workspace, Inspector, event timeline, and approvals. Chat adds mode, harness, and model selection. Inspector displays the latest graph node for the current revision, and the replayable timeline includes graph events alongside verification and review events.

## Isolated development

Use the V2 checkout, a private config, and a private state directory. Configure repositories with absolute paths and independent verifier commands. Use a scratch repo for development. Pin the read-only Hermes checkout and set finite native and API budgets. Keep local Git delivery approvals enabled while validating. Follow the existing adapter setup for credentials, which are resolved from owner-only files in the chosen V2 state directory.

```sh
cd /Users/manpao/Downloads/syntropic-v2
uv venv .venv
uv pip install --python .venv/bin/python -r requirements-langgraph.txt
(cd frontend && npm ci && npm run build)
.venv/bin/python app.py serve --config /absolute/path/v2-config.json --state /absolute/path/v2-state --port 8792
# Second terminal, same checkout, config, and state:
.venv/bin/python app.py worker --config /absolute/path/v2-config.json --state /absolute/path/v2-state
```

The tested versions are LangGraph 1.2.24 and SQLite checkpointer 3.1.3. Their supported APIs are covered in [LangGraph persistence](https://docs.langchain.com/oss/python/langgraph/persistence) and [interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts). The existing V1 macOS install tooling targets its existing runtime path. Use the isolated commands above for V2.

V2 keeps the existing task schema. To evaluate retained V1 conversation and task history, an operator can restore an SQLite online backup into an isolated V2 state folder. Keep that copied data private and start the V2 server without a worker to inspect it first. File-backed artifacts and original worktrees require separate migration. Imported receipts without their worktree remain historical and do not qualify as current verification or delivery evidence. External credentials, tokens, and approval flags should be reviewed before enabling a worker on imported state. Production history was not copied during development.

## Evidence

| Check | V1 | V2 |
| --- | --- | --- |
| Guarded Python regression | 92 passed in 98.451 s | 95 passed in 115.259 s, including three new LangGraph tests |
| Same greeting fixture, 3 runs, same Python interpreter | 1.091 / 0.896 / 0.807 s | 1.532 / 0.913 / 0.864 s |
| Median greeting fixture Worker to Done | 0.896 s | 0.913 s |
| Explorer live team | Prior V1 hybrid evidence used a Qwen Supervisor and Luna Worker/Reviewer after correcting verifier configuration | Luna Medium Planner, Worker, and separate Reviewer. 69.041 s through prepared review. Six independent cases passed. |

The greeting runs used a deterministic native harness fixture, real Git worktrees, and the same independent verifier. Startup effects are included, and these three samples do not establish a general latency difference. The Explorer runs passed the same acceptance specification. The role assignments and timing boundaries differ, so their wall times are not directly comparable.

The live V2 Reviewer accepted the first Explorer patch. The regression fixture separately demonstrates feedback, worker correction, and independent retest. A second verifier invocation confirmed all six cases and the unchanged specification. An accidental bytecode file created by the first external recheck triggered the workspace hash guard on owner resume. After removing that generated file and rerunning with bytecode disabled, the graph finished from the saved checkpoint with zero additional native calls. Delivery stayed local and recorded no commit, push, or PR URL.

| Live V2 stage | Wall time | Sampled child-tree peak RSS | Sampled CPU time |
| --- | --- | --- | --- |
| Planner | 22.054 s | 170,033,152 B | 0.53 s |
| Worker | 34.370 s | 166,674,432 B | 0.44 s |
| Verifier | 0.263 s | 950,272 B | 0 s |
| Reviewer | 11.571 s | 162,775,040 B | 0.29 s |

Child metrics exclude remote compute and GPU allocation. The Explorer checkpoint database was 106,496 B after owner resume. There is no production checkpoint retention policy yet.

Crash coverage includes killing the real worker process while the fixture verifier was running. A new process reaped the recorded child, and explicit resume completed the task with one Worker call total. Additional regression coverage exercises interruption and approval replay, cancellation, revision fences, no-progress limits, provider isolation, and delivery reconciliation against a bare local remote and fake GitHub CLI. Individual live calls to Claude, GLM, DSH, Kimi, DeepSeek, and commercial API endpoints were not exercised. No GitHub delivery or production data migration was attempted.

The final React build passed strict TypeScript and Vite compilation. Four component tests and all 11 Playwright tests passed. The browser suite used the isolated server on port 8792 and the accepted Explorer fixture. It checked persisted provider changes, workflow node display, mobile layout, prepared delivery status, and event replay after reconnect. The Vite bundle-size advisory remains.

Local evidence is under `evidence/langgraph-v2/` in the V2 worktree. It includes the Explorer task's event and resource summary, paired fixture latency samples, and the Inspector screenshot. Evidence files and test state are ignored by Git. The live task completed locally and retained its prepared artifacts.
