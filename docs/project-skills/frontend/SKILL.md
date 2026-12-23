---
name: frontend
description: Build and verify Syntropic's React and TypeScript UI, including accessibility, responsive layout, and task state.
---

# Syntropic frontend

Use this for Chat, Settings, the task inspector, rendering, or other browser work.

1. Name the user action and the visible success condition. For a bug, reproduce it on the affected screen before editing.
2. Trace the screen in `frontend/src/main.tsx`, the relevant component, and any request or state type in `frontend/src/api.ts`. Reuse the existing components, CSS, and state path. Add a dependency only if the current stack cannot meet the requirement.
3. Cover the states the change can affect: loading, empty, errors, pending actions, and completion. For streams, use the server's task state as the source of truth and consider reconnects and duplicate events.
4. Keep controls keyboard accessible with clear labels and visible focus. Check mobile width and desktop. Preserve safe rendering of model output, Markdown, and links.
5. Run `npm run build` from `frontend/`. Use `npm run test:components` for rendering changes and the relevant Playwright case against an isolated app for user flows. Report the browser action and the visible result. Collect screenshots only when visual evidence helps.
