# Verified fix memory

## Per-repository work log

In the website, open **Knowledge → Repo wiki** and select a repository. Each
run shows the observed file changes, independent test attempts, and patch
review status. **Open patch** opens the task inspector for the current
revision, with the patch preview expanded. Earlier runs remain visible with
their recorded evidence. The additional evidence panel shows observed harness
turns, tool requests, and the number of prior chat messages delivered.
Claude Code and Codex tool events use the same event categories. The raw
tool inputs and outputs stay out of this view.

After each coding execution, Syntropic writes a Markdown work record under
`STATE/llm-wiki/projects/<repo>-<path-id>/wiki/`. Each project has its own
index. A run page records the observed harness, changed files, verifier attempts,
recalled lessons, and review or completion status. It links to a raw snapshot
of the execution evidence with the verifier log reference and receipt hash.
A failed or blocked execution can have a work record too. Model summaries and
private reasoning are excluded from these records. Patch review still happens
on the corresponding task. The work log records owner approval when the task
resumes after review. An explicit local commit adds a delivery page with the
confirmed commit SHA, branch, actor, and reviewed patch hash.

## Reusable lessons

Open a completed coding task in the task inspector and select **Save verified fix
to memory**. Enter the symptom, root cause, fix, and how to reproduce or verify
the behavior. The server checks the current task revision, repository and
worktree identity, passing receipt, and workspace hashes before saving. The
receipt establishes that the source work passed verification. The description
of its cause and fix is supplied by the owner.

Each save also produces a Markdown lesson in `STATE/llm-wiki/wiki/verified-fixes/`
with a link to a raw test evidence summary in `STATE/llm-wiki/raw/verified-fixes/`.
Open `STATE/llm-wiki/wiki/index.md` to browse the saved lessons. The evidence
includes the passing exit code, case count when available, changed files, and
the hash of the original receipt. Full test logs stay attached to the source
task. Earlier database lessons gain a wiki page when saved again from a
still-verifiable task. Knowledge → Saved fixes shows the verifier result and
wiki references.

The Markdown layout, authoring skill, and evidence checker come from
[Astro-Han/karpathy-llm-wiki](https://github.com/Astro-Han/karpathy-llm-wiki/tree/eafcc77001e496cc43499e4923b663aec722c813)
(MIT), bundled under `docs/project-skills/karpathy-llm-wiki`. The checker reports
missing raw evidence links in its summary even if its exit code is zero.
Syntropic validates that summary before publishing a lesson. Fidelity findings
remain advisory because the lesson includes an owner's account of the cause.
Syntropic applies the saved project and remote-sharing settings to recall.
Keep the generated vault out of generic indexed roots to preserve that scope.

**This project** is the default reuse scope. Choose **All projects** to make a
lesson eligible for recall from other configured projects. Remote sharing is a
separate checkbox. Leave it off for local inference only. Subscription coding
agents also require it to be on. A save for the same task revision updates the
lesson instead of creating a duplicate.

For a controlled comparison, set `fix_memory_recall: false` in a disposable
configuration to skip verified-fix retrieval while keeping chat history and
project evidence available. The default is enabled.

The coding graph ranks up to three candidates from the newest 200 eligible
lessons after filtering common words and folding simple English plurals. A
candidate needs at least two shared symptom terms and either half its symptom
terms in common or a separate shared cause term. The event timeline identifies
the source task and revision before the Worker starts. The prompt tells the
agent to reproduce the current issue and verify the cause before adapting a
candidate. Matching on similar words is a lead and can miss synonyms or surface
a different cause with the same symptom. No patch is applied by retrieval.

Run the isolated comparison from the repository root:

```sh
.venv/bin/python benchmarks/fix_memory_eval.py
```

The retrieval fixtures check recurring symptoms, similar symptoms with
different causes, project and remote sharing, and unrelated symptoms. They
include the Git patch and sign-in cases, which both mention a trailing newline.
This benchmark uses zero model calls.

Focused graph fixtures also check authentication, stale revisions, worktree
drift, project and remote scope, and whether a saved fix reaches the next
Worker prompt. A Playwright check saves a global lesson through the task
inspector. The feature does not automatically save fixes.
