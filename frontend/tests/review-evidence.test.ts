import { expect, it } from "vitest";
import { patchFootprint, deliveryMode } from "../src/reviewEvidence";

const patch = [
  "diff --git a/step.c b/step.c",
  "index 111..222 100644",
  "--- a/step.c",
  "+++ b/step.c",
  "@@ -1,1 +1,1 @@",
  "---count;",
  "+++count;",
  "diff --git a/extra.txt b/extra.txt",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/extra.txt",
  "@@ -0,0 +1 @@",
  "+One ordinary line",
  "",
].join("\n");
it("counts real hunk records, even when their content starts with -- or ++", () => {
  expect(patchFootprint(patch, ["step.c", "extra.txt"])).toEqual({
    files: 2,
    added: 2,
    removed: 1,
  });
});
it("distinguishes a legitimately unchanged text count from unsupported or truncated evidence", () => {
  expect(
    patchFootprint("diff --git a/x b/x\nold mode 100644\nnew mode 100755\n", [
      "x",
    ]),
  ).toEqual({ files: 1, added: 0, removed: 0 });
  expect(
    patchFootprint("diff --git a/x b/x\nGIT binary patch\nliteral 5\nabc\n", [
      "x",
    ]),
  ).toEqual({ files: 1, added: null, removed: null });
  expect(
    patchFootprint("diff --git a/x b/x\n@@ -2,3 +2,3 @@\n+incomplete\n", ["x"]),
  ).toEqual({ files: 1, added: null, removed: null });
  expect(patchFootprint("", undefined)).toEqual({
    files: null,
    added: null,
    removed: null,
  });
});
it("policy copy distinguishes separate owner actions, conflicting automatic requests and permitted automatic delivery", () => {
  const manual = {
    require_commit_approval: true,
    require_push_approval: true,
    automatic_pr_after_verification: false,
    require_owner_review_before_done: true,
  };
  expect(deliveryMode(manual, true)).toBe("manual");
  expect(
    deliveryMode({ ...manual, automatic_pr_after_verification: true }, true),
  ).toBe("gated");
  expect(
    deliveryMode(
      {
        ...manual,
        require_commit_approval: false,
        require_push_approval: false,
        automatic_pr_after_verification: true,
      },
      true,
    ),
  ).toBe("preauthorized");
  expect(deliveryMode(manual, false)).toBe("blocked");
  expect(deliveryMode(undefined, true)).toBe("unknown");
});
