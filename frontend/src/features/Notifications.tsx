import { useRef, useState } from "react";
import type { Snapshot } from "../api";
import { Badge, EmptyState, Modal } from "../components/System";
import { Button } from "../vendor/Button";
export function Notifications({
  snapshot: s,
  unread,
  error,
  close,
  open,
  mark,
}: {
  snapshot: Snapshot | null;
  unread: number | undefined;
  error: string;
  close: () => void;
  open: (id: string) => void;
  mark: () => Promise<unknown>;
}) {
  const [pending, setPending] = useState(false),
    lock = useRef(false);
  async function read() {
    if (lock.current || !unread) return;
    lock.current = true;
    setPending(true);
    try {
      await mark();
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return (
    <Modal
      title="Notifications"
      kind="inbox-dialog"
      error={error}
      close={close}
    >
      <div className="record-heading inbox-summary">
        <div>
          <strong>
            {unread === undefined
              ? "Checking inbox"
              : unread
                ? unread + " unread"
                : "No unread notifications"}
          </strong>
          {s && s.notifications.length > 0 && (
            <small>Showing the latest {s.notifications.length} updates.</small>
          )}
        </div>
        <Button
          variant="outline"
          disabled={!unread || pending}
          onClick={() => void read()}
        >
          {pending ? "Saving…" : "Mark as read"}
        </Button>
      </div>
      {!s ? (
        <p role="status">Loading notifications…</p>
      ) : !s.notifications.length ? (
        <EmptyState
          icon="inbox"
          title="All caught up."
          description="New reviews, approvals, and task updates will appear here."
        />
      ) : null}
      {s?.notifications.map((n) => (
        <article
          className="record-row inbox-row"
          key={n.id}
          data-unread={n.seen === 0 || n.seen === false}
        >
          <div className="record-heading">
            <Badge>{n.kind}</Badge>
            <small>
              {n.seen === 0 || n.seen === false
                ? "Unread"
                : n.seen === 1 || n.seen === true
                  ? "Read"
                  : ""}
            </small>
          </div>
          <p>{n.text}</p>
          {n.task_id && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                close();
                open(n.task_id!);
              }}
            >
              View task
            </Button>
          )}
        </article>
      ))}
    </Modal>
  );
}
