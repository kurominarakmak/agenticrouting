import { Icon } from "./System";
import { pageIcon, type Page } from "./WorkspaceShell";
import { hashFor } from "../navigation";

const destinations = [
  { page: "Chat", title: "Chat" },
  { page: "Tasks", title: "Tasks" },
  { page: "Knowledge", title: "Knowledge" },
  { page: "Models / Harnesses", title: "Models" },
] as const;

export function QuickNav({
  page,
  navigate,
}: {
  page: Page;
  navigate: (next: Page) => void;
}) {
  return (
    <nav aria-label="Quick navigation" className="quick-nav">
      {destinations.map(({ page: next, title }) => (
        <a
          key={next}
          href={hashFor[next]}
          aria-current={next === page ? "page" : undefined}
          onClick={(event) => {
            if (
              event.button === 0 &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey
            ) {
              event.preventDefault();
              navigate(next);
            }
          }}
        >
          <Icon name={pageIcon[next]} size={18} />
          <span>{title}</span>
        </a>
      ))}
    </nav>
  );
}
