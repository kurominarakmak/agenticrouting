import type { RefObject, ReactNode } from "react";
import type { Snapshot, Task } from "../api";
import { Button } from "../vendor/Button";
import { Badge, BrandMark, Icon, type IconName, statusLabel } from "./System";

export const pages = [
  "Chat",
  "Tasks",
  "Knowledge",
  "Models / Harnesses",
  "Settings",
] as const;
export type Page = (typeof pages)[number];
export const pageIcon: Record<Page, IconName> = {
  Chat: "chat",
  Tasks: "tasks",
  Knowledge: "knowledge",
  "Models / Harnesses": "models",
  Settings: "settings",
};
type Conversation = Snapshot["conversations"][number];
export function Sidebar({
  drawer,
  closeRef,
  onClose,
  page,
  navigate,
  onNew,
  attention,
  allAttention,
  openTask,
  conversations,
  choose,
  active,
  more,
  loading,
}: {
  drawer: boolean;
  closeRef: RefObject<HTMLButtonElement>;
  onClose: () => void;
  page: Page;
  navigate: (p: Page) => void;
  onNew: () => void;
  attention: Task[];
  allAttention: () => void;
  openTask: (id: string) => void;
  conversations: Conversation[];
  choose: (id: string) => void;
  active: string;
  more?: ReactNode;
  loading: boolean;
}) {
  const shownAttention = attention.slice(0, 5);
  return (
    <aside id="workspace-sidebar" aria-label="Workspace sidebar">
      <div className="rail-brand">
        <BrandMark />
        <div>
          <strong>Syntropic</strong>
          <small>Personal workspace</small>
        </div>
        {drawer && (
          <Button
            ref={closeRef}
            className="close-sidebar"
            aria-label="Close menu"
            onClick={onClose}
          >
            <Icon name="close" />
          </Button>
        )}
      </div>
      <Button className="new-chat" onClick={onNew} aria-label="＋ New chat">
        <Icon name="plus" />
        New chat
      </Button>
      <div className="rail-label">Workspace</div>
      <nav aria-label="Workspace">
        {pages.map((p) => (
          <Button
            key={p}
            aria-current={page === p ? "page" : undefined}
            className={page === p ? "selected" : ""}
            onClick={() => navigate(p)}
          >
            <Icon name={pageIcon[p]} />
            <span>{p}</span>
          </Button>
        ))}
      </nav>
      <div className="rail-scroll">
        {attention.length > 0 && (
          <section className="sidebar-attention" aria-label="Needs attention">
            <h2>
              Needs attention <Badge tone="attention">{attention.length}</Badge>
            </h2>
            {shownAttention.map((t) => (
              <Button
                key={t.id}
                className="sidebar-item attention-item"
                onClick={() => openTask(t.id)}
              >
                <i className="attention-dot" aria-hidden="true" />
                <span>
                  {t.title}
                  <small>
                    {t.route.multi_project && t.repo ? t.repo + " · " : ""}
                    {statusLabel(t.status)}
                  </small>
                </span>
              </Button>
            ))}
            {attention.length > shownAttention.length && (
              <Button className="rail-more" onClick={allAttention}>
                View all {attention.length}
                <Icon name="arrow" size={12} />
              </Button>
            )}
          </section>
        )}
        <section className="rail-recents" aria-label="Recent conversations">
          <h2>Recent conversations</h2>
          {conversations
            .filter(
              (c) =>
                c.id === active ||
                !shownAttention.some((t) => t.conversation === c.id) ||
                shownAttention.some(
                  (t) => t.conversation === c.id && t.route.multi_project,
                ),
            )
            .map((c) => (
              <Button
                className="sidebar-item"
                data-active={active === c.id}
                key={c.id}
                onClick={() => choose(c.id)}
                title={c.title || "Conversation"}
              >
                <Icon name="chat" size={14} />
                <span>{c.title || "New conversation"}</span>
              </Button>
            ))}
          {!conversations.length && !loading && (
            <p className="rail-hint">Your chats will appear here.</p>
          )}
          {more}
        </section>
      </div>
      <div className="rail-foot">
        <span className="workspace-avatar">S</span>
        <div>
          <strong>Local workspace</strong>
          <small>Personal AI Work</small>
        </div>
      </div>
    </aside>
  );
}
export function Topbar({
  toggleRef,
  drawer,
  toggle,
  page,
  conversationTitle,
  worker,
  showActivity,
  onActivity,
  onSearch,
  unread,
  onInbox,
}: {
  toggleRef: RefObject<HTMLButtonElement>;
  drawer: boolean;
  toggle: () => void;
  page: Page;
  conversationTitle?: string;
  worker: boolean | undefined;
  showActivity: boolean;
  onActivity: () => void;
  onSearch: () => void;
  unread: number | undefined;
  onInbox: () => void;
}) {
  return (
    <header className="topbar">
      <Button
        ref={toggleRef}
        aria-label="Toggle sidebar"
        aria-controls="workspace-sidebar"
        aria-expanded={drawer}
        onClick={toggle}
      >
        <Icon name="panel" size={18} />
      </Button>
      <div
        className="crumb"
        data-thread={page === "Chat" && !!conversationTitle}
      >
        <Icon name={pageIcon[page]} />
        <strong>{page === "Models / Harnesses" ? "Models" : page}</strong>
        {page === "Chat" && conversationTitle && (
          <>
            <i>/</i>
            <span title={conversationTitle}>{conversationTitle}</span>
          </>
        )}
      </div>
      <span
        className="health"
        data-online={worker === true}
        title={
          worker === undefined
            ? "Checking worker"
            : worker
              ? "Home worker online"
              : "Worker offline"
        }
      >
        <span className="health-label">
          {worker === undefined
            ? "Checking worker…"
            : worker
              ? "Home worker online"
              : "Worker offline"}
        </span>
        <span className="health-short" aria-hidden="true">
          {worker === undefined ? "Checking" : worker ? "Online" : "Offline"}
        </span>
      </span>
      <div className="search-control">
        <Button
          className="search-launch"
          onClick={onSearch}
          aria-label="Search workspace"
          aria-keyshortcuts="Meta+K Control+K"
          title="Search workspace (⌘/Ctrl K)"
        >
          <Icon name="search" />
          <span>Search</span>
        </Button>
        <kbd aria-hidden="true">
          {/Mac|iPad|iPhone/i.test(navigator.platform) ? "⌘ K" : "Ctrl K"}
        </kbd>
      </div>
      {page === "Chat" && (
        <Button
          className="agent-activity-toggle"
          title="Show or hide agent activity"
          aria-expanded={showActivity}
          aria-controls="agent-activity"
          onClick={onActivity}
        >
          <Icon name="pulse" />
          <span>Agents</span>
        </Button>
      )}
      <Button
        className="notifications-button"
        onClick={onInbox}
        aria-label="Notifications"
        title={
          unread === undefined
            ? "Loading notifications"
            : unread
              ? `${unread} unread notifications`
              : "No unread notifications"
        }
      >
        <Icon name="bell" size={17} />
        {!!unread && <span className="bell-dot" aria-hidden="true" />}
      </Button>
    </header>
  );
}
