import { useState } from "react";
import type { Task } from "../api";
import {
  Badge,
  EmptyState,
  Icon,
  PageHeading,
  TaskCard,
} from "../components/System";
import { Button } from "../vendor/Button";
const lanes = ["To Do", "In Progress", "In Review", "Blocked", "Done"];
export function needsAttention(t: Task) {
  return [
    "awaiting_approval",
    "review",
    "blocked",
    "failed",
    "triage",
  ].includes(t.status);
}
export function useTaskFilters() {
  const [query, edit] = useState(""),
    [filter, filterBy] = useState("all");
  return { query, edit, filter, filterBy };
}
const statuses = {
  all: "All statuses",
  attention: "Needs attention",
  active: "Active",
  failed: "Failed",
  cancelled: "Cancelled",
  paused: "Paused",
  awaiting_approval: "Awaiting approval",
  done: "Completed",
};
export function TasksView({
  filters,
  all,
  loaded,
  busy,
  more,
  loadMore,
  onOpen,
  onNew,
}: {
  filters: ReturnType<typeof useTaskFilters>;
  all: Task[];
  loaded: boolean;
  busy: boolean;
  more: boolean;
  loadMore: () => void;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const { query, edit: setQuery, filter, filterBy: setFilter } = filters;
  const active = (t: Task) =>
    !["done", "archived", "cancelled"].includes(t.status);
  const filtered = all.filter(
    (t) =>
      (filter === "all" ||
        (filter === "active"
          ? active(t)
          : filter === "attention"
            ? needsAttention(t)
            : t.status === filter)) &&
      (t.title + " " + t.id + " " + (t.repo || ""))
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <PageHeading
        label="Workspace"
        title="Tasks"
        description="Follow work from the queue to its verified result."
        action={
          <Button variant="primary" onClick={onNew}>
            <Icon name="plus" />
            New task
          </Button>
        }
      />
      <div className="task-filters">
        <label className="input-wrap">
          <Icon name="search" />
          <input
            aria-label="Search tasks"
            placeholder="Search loaded tasks…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          {Object.entries(statuses).map(([k, v]) => (
            <option value={k} key={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {filtered.length ? (
        <div className="kanban">
          {lanes.map((l, i) => {
            const group = filtered.filter((t) => t.column === l);
            return group.length ? (
              <section className="lane" key={l} data-lane={i}>
                <h2>
                  <i aria-hidden="true" />
                  {l} <Badge>{group.length}</Badge>
                </h2>
                {group.map((t) => (
                  <TaskCard key={t.id} task={t} onOpen={onOpen} />
                ))}
              </section>
            ) : null;
          })}
        </div>
      ) : (
        <EmptyState
          icon="tasks"
          title={
            !loaded
              ? "Loading tasks…"
              : all.length
                ? "No tasks match these filters."
                : "No tasks yet. Start one from Chat."
          }
          description={
            loaded && !all.length
              ? "Queued tasks, patches, and their checks will appear here."
              : undefined
          }
          action={
            all.length ? (
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      )}
      {more && (
        <Button variant="outline" disabled={busy} onClick={loadMore}>
          {busy ? "Loading older tasks…" : "Load older tasks"}
        </Button>
      )}
    </>
  );
}
