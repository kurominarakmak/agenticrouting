import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "../vendor/Button";
import type { Task } from "../api";

const paths = {
  chat: "M5 5.5h14v10H10l-4.5 3v-3H5z",
  tasks: "M4 6h4v12H4z M10 6h4v8h-4z M16 6h4v10h-4z",
  knowledge:
    "M3.5 5.5c3.6-.7 6.1.1 8.5 2 2.4-1.9 4.9-2.7 8.5-2v12c-3.5-.7-6 .1-8.5 2-2.5-1.9-5-2.7-8.5-2z M12 7.5v12",
  models: "m12 3 8 4.5v9L12 21l-8-4.5v-9z M4 7.5 12 12l8-4.5 M12 12v9",
  settings: "M4 7h6m4 0h6M4 17h10m4 0h2 M10 4v6m4 4v6",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M15 15l5 5",
  plus: "M12 5v14 M5 12h14",
  chevron: "m9 6 6 6-6 6",
  down: "m6 9 6 6 6-6",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  upRight: "M6 18 18 6M6 6h12v12",
  repo: "M6 4v11a3 3 0 0 1 3-3h10V4z M6 15v2a2 2 0 0 0 2 2h11",
  status: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z",
  check: "m5 12 5 5 9-10",
  alert: "m12 4 9 15H3z M12 9v4m0 2v.2",
  pulse: "M2 12h5l2.5-6 5 12 2.5-6h5",
  branch:
    "M7 7v10m0-3c7 0 10-2 10-6 M9 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M19 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0z M9 19a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  bell: "M6 9a6 6 0 1 1 12 0c0 7 2 7 2 8H4c0-1 2-1 2-8z M10 20h4",
  panel: "M3 5h18v14H3z M9 5v14",
  close: "m6 6 12 12m0-12L6 18",
  command:
    "M8 8h8v8H8z M8 8H6a2 2 0 1 1 2-2v2z M16 8V6a2 2 0 1 1 2 2z M16 16h2a2 2 0 1 1-2 2z M8 16v2a2 2 0 1 1-2-2z",
  file: "M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6m-6 4h6",
  code: "m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 18",
  star: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
  timer: "M12 7v5l3 2 M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0z",
  sun: "M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.5 1.5m9.8 9.8 1.5 1.5m0-12.8-1.5 1.5m-9.8 9.8-1.5 1.5",
  moon: "M19.6 14a8 8 0 0 1-9.7-9.6A8.2 8.2 0 1 0 19.6 14z",
  monitor: "M3 4h18v12H3z M12 16v4m-5 0h10",
  inbox: "m6 5-4 9v5h20v-5l-4-9z M2 14h6l2 2h4l2-2h6",
  plug: "M8 3v5m8-5v5 M5 8h14v2a7 7 0 0 1-14 0z M12 17v4",
} as const;
export type IconName = keyof typeof paths;
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      focusable="false"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function BrandMark({ large = false }: { large?: boolean }) {
  return (
    <span aria-hidden="true" className={"brand-mark" + (large ? " large" : "")}>
      <svg viewBox="0 0 32 32" fill="none">
        <path d="m4 19 9-12h8l-9 12z" fill="currentColor" />
        <path d="m12 25 9-12h7l-9 12z" fill="currentColor" opacity=".7" />
      </svg>
    </span>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "ready" | "attention" | "accent";
}) {
  return (
    <span className="badge" data-tone={tone}>
      {children}
    </span>
  );
}
export function PageHeading({
  label,
  title,
  description,
  action,
}: {
  label: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">
          <i aria-hidden="true" />
          {label}
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function Panel({
  title,
  description,
  icon,
  children,
}: {
  title: string;
  description?: string;
  icon: IconName;
  children?: ReactNode;
}) {
  return (
    <section className="surface-panel" aria-label={title}>
      <div className="section-title">
        <span className="icon-tile">
          <Icon name={icon} />
        </span>
        <div>
          <h2>{title}</h2>
          {description && <p>{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="icon-tile">
        <Icon name={icon} size={20} />
      </span>
      <strong role="status">{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function statusLabel(status: string) {
  return (
    (
      {
        done: "Completed",
        running: "In progress",
        verifying: "Verifying",
        review: "In review",
        ready: "Queued",
        awaiting_approval: "Awaiting approval",
        waiting_dependency: "Waiting on dependency",
      } as Record<string, string>
    )[status] || status.replaceAll("_", " ")
  );
}
export function taskTone(task: Task) {
  return task.column === "Done"
    ? "ready"
    : task.column === "Blocked" || task.status === "awaiting_approval"
      ? "attention"
      : task.column === "In Progress" || task.column === "In Review"
        ? "accent"
        : "neutral";
}
export function TaskCard({
  task,
  onOpen,
}: {
  task: Task;
  onOpen: (id: string) => void;
}) {
  return (
    <Button
      data-task-id={task.id}
      className="task-card"
      onClick={() => onOpen(task.id)}
    >
      <span className="task-kicker">
        <span className="task-status" data-tone={taskTone(task)}>
          {statusLabel(task.status)}
        </span>
        {task.repo && (
          <small className="task-repo">
            <Icon name="repo" size={12} />
            {task.repo}
          </small>
        )}
      </span>
      <h3>{task.title}</h3>
      {task.activity && <p>{task.activity}</p>}
    </Button>
  );
}
export function Modal({
  title,
  close,
  error,
  children,
  kind,
  hideClose = false,
}: {
  title: string;
  close?: () => void;
  error?: string;
  children: ReactNode;
  kind?: string;
  hideClose?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current,
      opener = document.activeElement;
    d?.showModal();
    return () => {
      d?.close();
      if (opener instanceof HTMLElement && opener.isConnected)
        requestAnimationFrame(() => {
          if (!document.querySelector("dialog[open]")) opener.focus();
        });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close?.();
      }}
      aria-label={title}
      className={kind || (!close ? "connect-dialog" : undefined)}
    >
      <div className="dialog-header">
        <h2>{title}</h2>
        {close && !hideClose && (
          <Button
            onClick={close}
            aria-label="Close dialog"
            title="Close dialog"
          >
            <Icon name="close" />
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {children}
    </dialog>
  );
}
