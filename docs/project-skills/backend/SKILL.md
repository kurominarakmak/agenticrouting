---
name: backend
description: Build and verify Syntropic's Python API, task orchestration, persistence, and provider integrations.
---

# Syntropic backend

Use this for API behavior, task state, orchestration, storage, provider calls, or background jobs.

1. Identify the request, the code that owns the behavior, and the expected response or state transition. Reproduce a bug through the public entry point when practical.
2. Trace `app.py` to `workflows.py`, `graph_engine.py`, or the relevant adapter. Reuse the current service and data structures. Hermes claims work and keeps task history. LangGraph owns graph transitions and checkpoints for manual workflows. Keep one owner for each state change.
3. Validate at the API, storage, and tool boundaries. Preserve owner authentication, repository scope, role permissions, provider budgets, structured outputs, and publication approvals. Keep secrets out of responses and logs.
4. For durable changes, check old records, retries, cancellation, superseded revisions, and crash recovery where relevant. Fence side effects with the current task revision and use existing idempotency or reconciliation paths.
5. Use the closest Python fixture with isolated state and a disposable repository. Prefer a deterministic provider fixture for transport, timeouts, and budgets. Use independent acceptance to prove a worktree outcome. If live credentials or tooling are unavailable, say which checks used fixtures.
