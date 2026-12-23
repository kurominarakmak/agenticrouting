# Verified fix memory

Open a completed coding task in the task inspector and select **Save verified fix
to memory**. Enter the symptom, root cause, fix, and how to reproduce or verify
the behavior. The server checks the current task revision, repository and
worktree identity, passing receipt, and workspace hashes before saving. The
receipt establishes that the source work passed verification. The description
of its cause and fix is supplied by the owner.

**This project** is the default reuse scope. Choose **All projects** to make a
lesson eligible for recall from other configured projects. Remote sharing is a
separate checkbox. Leave it off for local inference only. Subscription coding
agents also require it to be on. A save for the same task revision updates the
lesson instead of creating a duplicate.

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
