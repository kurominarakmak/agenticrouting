# Pstack in Syntropic

Syntropic includes all 60 skills from Lauren Tan’s Pstack at the pinned revision
below. The [bundled library](pstack-upstream/skills/) preserves the upstream
skill files, playbooks, supporting files, and [MIT license](pstack-upstream/LICENSE).
Read the [upstream guide](pstack-upstream/README.md) for the original workflow.

Select **Single Agent** or **Agent Team** in Chat, then type:

```text
/poteto-mode --skill tdd Reproduce the empty-list bug, fix it, and rerun the repro.
/poteto-mode --skill architect Compare two designs for the task status API.
```

Use any skill directory name from the bundled library or one of the Syntropic
skills below. One selected skill is
attached to the Planner and Worker guidance for the task. An existing task keeps
its selection on ordinary follow-ups and checkpoint resumes. To change its
selection, start a task follow-up with a different `--skill`.

Plain `/poteto-mode` still uses the compact bug, feature, refactor, and
performance playbook. Either mode keeps the English Ponytail methodology. The
Reviewer uses the common review checklist and its own verification evidence.

This integration provides the selected skill document as reference. Supporting
files stay available in the bundled library. Syntropic does not automatically
expand linked skills or run upstream scripts, commands, agent swarms, or plugins.
Model choices, tool permissions, budgets, and approvals still come from Syntropic.
Some upstream workflows require Cursor or other tools to run in full.

Source: [Lauren Tan’s Pstack at `e0fae64`](https://github.com/cursor/plugins/tree/e0fae64e0be6c42c5fcdc5f11f6f96e144c55091/pstack).

## Syntropic project skills

| Selector | Use it for |
| --- | --- |
| [`frontend`](project-skills/frontend/SKILL.md) | React and TypeScript, accessible controls, responsive layout, user-visible states, and browser checks |
| [`backend`](project-skills/backend/SKILL.md) | Python APIs, providers, permissions, LangGraph checkpoints, persistence, and independent acceptance |
| [`full-stack`](project-skills/full-stack/SKILL.md) | A complete browser-to-API flow, including durable tasks and reconnects when relevant |

Use the same selector, for example `/poteto-mode --skill frontend Fix the task
inspector layout on mobile`. These project skills are kept separately from
the pinned Pstack files.
