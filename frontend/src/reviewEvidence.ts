import type { PreparedDelivery } from "./api";

export interface PatchFootprint {
  files: number | null;
  added: number | null;
  removed: number | null;
}

/**
 * Count single-parent unified-diff hunk records, not file headers or source-line contents.
 * Declared hunk lengths make truncated or unsupported data explicit rather than a false zero.
 */
export function patchFootprint(
  patch: string,
  paths?: readonly string[],
): PatchFootprint {
  let members = 0,
    added = 0,
    removed = 0,
    old = 0,
    next = 0,
    inHunk = false,
    supported = true;
  const rows = patch.split(/\r?\n/);
  for (const line of rows) {
    if (line.startsWith("diff --git ")) {
      if (old || next) supported = false;
      members++;
      inHunk = false;
      old = 0;
      next = 0;
      continue;
    }
    if (line.startsWith("@@")) {
      if (old || next) supported = false;
      const match = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      if (!match) {
        supported = false;
        inHunk = false;
        old = 0;
        next = 0;
        continue;
      }
      old = match[1] === undefined ? 1 : Number(match[1]);
      next = match[2] === undefined ? 1 : Number(match[2]);
      inHunk = old > 0 || next > 0;
      continue;
    }
    if (!inHunk) {
      if (
        line === "GIT binary patch" ||
        /^Binary files .* differ$/.test(line) ||
        line.startsWith("diff --cc ") ||
        line.startsWith("diff --combined ")
      )
        supported = false;
      continue;
    }
    if (line.startsWith("\\ No newline at end of file")) continue;
    if (line.startsWith("+")) {
      next--;
      added++;
    } else if (line.startsWith("-")) {
      old--;
      removed++;
    } else if (line.startsWith(" ")) {
      old--;
      next--;
    } else {
      supported = false;
      inHunk = false;
      continue;
    }
    if (old < 0 || next < 0) supported = false;
    if (old === 0 && next === 0) inHunk = false;
  }
  const files = paths?.length ? new Set(paths).size : members || null;
  const hasText = !!patch.trim() && members > 0 && supported && !old && !next;
  return {
    files,
    added: hasText ? added : null,
    removed: hasText ? removed : null,
  };
}
export function deliveryMode(
  policy: PreparedDelivery["policy"] | undefined,
  publishAllowed: boolean,
) {
  if (!publishAllowed) return "blocked" as const;
  if (!policy) return "unknown" as const;
  if (!policy.automatic_pr_after_verification) return "manual" as const;
  return policy.require_commit_approval || policy.require_push_approval
    ? ("gated" as const)
    : ("preauthorized" as const);
}
export const deliveryNotes: Record<ReturnType<typeof deliveryMode>, string> = {
  manual: "Commit, push and PR creation are separate owner actions.",
  gated:
    "Automatic delivery is not active: separate owner actions are still required.",
  preauthorized:
    "Repository policy preauthorizes automatic delivery after verification, subject to task restrictions. Completing this review is a separate decision.",
  blocked: "Publication is blocked for this patch.",
  unknown:
    "Review and repository delivery are separate decisions. Check the repository policy before publishing.",
};
