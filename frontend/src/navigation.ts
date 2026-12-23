import type { Page } from "./components/WorkspaceShell";

/** Only public view identifiers belong in URLs. Thread IDs, task IDs and drafts stay out of browser history. */
export const hashFor: Record<Page, string> = {
  Chat: "#/chat",
  Tasks: "#/tasks",
  Knowledge: "#/knowledge",
  "Models / Harnesses": "#/models",
  Settings: "#/settings",
};
export const pageAt = (hash: string): Page =>
  (Object.entries(hashFor).find(([, value]) => value === hash)?.[0] as
    Page | undefined) || "Chat";
export function pushView(page: Page) {
  if (pageAt(window.location.hash) === page) return;
  window.history.pushState(null, "", window.location.pathname + hashFor[page]);
}
