---
name: full-stack
description: Deliver and verify a Syntropic change across the browser, API, graph worker, and persisted task state.
---

# Syntropic full stack

Use this when a user action crosses the React UI and Python API or changes a durable workflow.

1. Define the observable finish condition from the user's point of view. Trace the shortest path from the UI control through `frontend/src/api.ts`, the Python endpoint, and any task, checkpoint, or event it creates.
2. Agree on request and response fields before implementation. Reuse the existing API and UI components. Change callers together and account for old records or clients that omit new fields.
3. Implement one complete slice. Keep identity, permissions, success, and errors authoritative in the backend. Display those states accurately in the UI, including loading, failure, and reconnect when the flow is durable.
4. Verify the same flow in an isolated environment from the browser to the API and back. For a background task, prove that the durable task reaches the expected state and that reconnect shows the same outcome. Check denied or cancelled actions when the flow changes permissions or delivery.
5. Report the user-visible result, the endpoint or task evidence, the tests that actually ran, and any live provider or deployment checks still pending.
