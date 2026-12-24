import { useState } from "react";
import { Button } from "../vendor/Button";
import type { Task } from "../api";
export function VerifiedFixForm({
  task,
  save,
}: {
  task: Task;
  save: (data: unknown) => Promise<unknown>;
}) {
  const [saving, setSaving] = useState(false);
  return (
    <details className="card">
      <summary>
        {task.fix_memory_scope
          ? `Verified fix saved · ${task.fix_memory_scope}`
          : "Save verified fix to memory"}
      </summary>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const values = new FormData(form);
          setSaving(true);
          try {
            const saved = await save({
              task_id: task.id,
              conversation: task.conversation,
              revision: task.revision,
              symptom: values.get("symptom"),
              cause: values.get("cause"),
              fix: values.get("fix"),
              check: values.get("check"),
              scope: values.get("scope"),
              share_frontier: values.has("share_frontier"),
            });
            if (saved) form.closest("details")?.removeAttribute("open");
          } finally {
            setSaving(false);
          }
        }}
      >
        <label>
          Symptom{" "}
          <textarea
            name="symptom"
            required
            maxLength={600}
            defaultValue={task.title}
          />
        </label>
        <label>
          Root cause <textarea name="cause" required maxLength={600} />
        </label>
        <label>
          Fix <textarea name="fix" required maxLength={600} />
        </label>
        <label>
          Reproduction or verification check{" "}
          <textarea
            name="check"
            required
            maxLength={600}
            defaultValue={`Configured acceptance passed on revision ${task.revision}. Add the specific cases that reproduce and verify this fix.`}
          />
        </label>
        <label>
          Reuse in{" "}
          <select
            name="scope"
            defaultValue={task.fix_memory_scope || "project"}
          >
            <option value="project">This project</option>
            <option value="global">All projects</option>
          </select>
        </label>
        <label>
          <input type="checkbox" name="share_frontier" /> Allow this lesson in
          remote model prompts, including subscription coding agents
        </label>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save verified fix"}
        </Button>
      </form>
    </details>
  );
}
