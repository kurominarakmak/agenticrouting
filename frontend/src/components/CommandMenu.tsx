import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Snapshot, Task } from "../api";
import { Icon, Modal, type IconName, statusLabel } from "./System";
import { pages, pageIcon, type Page } from "./WorkspaceShell";
type Choice = {
  id: string;
  type: "Pages" | "Recent conversations" | "Loaded tasks";
  name: string;
  meta: string;
  icon: IconName;
  run: () => void;
};
export function CommandMenu({
  conversations,
  tasks,
  onPage,
  onChat,
  onTask,
  close,
}: {
  conversations: Snapshot["conversations"];
  tasks: Task[];
  onPage: (p: Page) => void;
  onChat: (id: string) => void;
  onTask: (id: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState(""),
    [index, setIndex] = useState(0);
  const list = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);
  const choices = useMemo(() => {
    const all: Choice[] = [
      ...pages.map((p) => ({
        id: "page-" + p,
        type: "Pages" as const,
        name: p,
        meta: "Navigate",
        icon: pageIcon[p],
        run: () => onPage(p),
      })),
      ...conversations.map((c) => ({
        id: "conv-" + c.id,
        type: "Recent conversations" as const,
        name: c.title || "New conversation",
        meta: "Conversation",
        icon: "chat" as const,
        run: () => onChat(c.id),
      })),
      ...tasks.map((t) => ({
        id: "task-" + t.id,
        type: "Loaded tasks" as const,
        name: t.title,
        meta: [t.repo, statusLabel(t.status)].filter(Boolean).join(" · "),
        icon: "tasks" as const,
        run: () => onTask(t.id),
      })),
    ];
    const terms = query.trim().toLocaleLowerCase().split(/\s+/);
    const filtered = all.filter((c) =>
      terms.every((t) =>
        (c.name + " " + c.meta + " " + c.id).toLocaleLowerCase().includes(t),
      ),
    );
    return (["Pages", "Recent conversations", "Loaded tasks"] as const).flatMap(
      (group) =>
        filtered.filter((c) => c.type === group).slice(0, query ? 18 : 4),
    );
  }, [conversations, tasks, onPage, onChat, onTask, query]);
  const active = Math.min(index, Math.max(0, choices.length - 1));
  useEffect(() => {
    document
      .getElementById(list + "-" + active)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, list, query]);
  function go(c: Choice) {
    close();
    c.run();
  }
  return (
    <Modal
      title="Search workspace"
      kind="command-dialog"
      close={close}
      hideClose
    >
      <div className="command-field">
        <Icon name="search" size={20} />
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-label="Search pages, recent conversations, and loaded tasks"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={list}
          aria-activedescendant={
            choices.length ? list + "-" + active : undefined
          }
          value={query}
          placeholder="Jump to a page, chat, or task…"
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (choices.length)
                setIndex(
                  (active + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
                    choices.length,
                );
            }
            if (e.key === "Enter" && choices[active]) {
              e.preventDefault();
              go(choices[active]);
            }
          }}
        />
        <button
          type="button"
          className="kbd-close"
          onClick={close}
          aria-label="Close search"
        >
          <span className="desktop-shortcut">Esc</span>
          <span className="compact-close">Close</span>
        </button>
      </div>
      <p className="search-scope">
        Pages, recent conversations, and loaded tasks
      </p>
      <div
        id={list}
        role="listbox"
        aria-label="Matches"
        className="command-results"
      >
        {choices.map((c, i) => (
          <div key={c.id} role="presentation">
            {(!i || choices[i - 1].type !== c.type) && (
              <div className="group-label" aria-hidden="true">
                {c.type}
              </div>
            )}
            <button
              type="button"
              role="option"
              id={list + "-" + i}
              aria-selected={active === i}
              tabIndex={-1}
              onMouseMove={() => setIndex(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(c)}
            >
              <Icon name={c.icon} />
              <span>{c.name}</span>
              <small>{c.meta}</small>
            </button>
          </div>
        ))}
      </div>
      {!choices.length && (
        <div className="command-none" role="status">
          No matches in this workspace view.
        </div>
      )}
      <footer>
        <span>
          <kbd>↑</kbd> <kbd>↓</kbd> Navigate
        </span>
        <span>
          <kbd>↵</kbd> Open
        </span>
      </footer>
    </Modal>
  );
}
