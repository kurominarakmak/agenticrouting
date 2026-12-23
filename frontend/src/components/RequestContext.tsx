import { Icon } from "./System";

interface RequestContextProps {
  intent: "ask" | "task";
  projects: string[];
  model: string;
  route: string;
  effort?: string;
  fast?: boolean;
}

/** A read-only summary of the *next* send. It neither grants access nor queues work. */
export function RequestContext({
  intent,
  projects,
  model,
  route,
  effort,
  fast,
}: RequestContextProps) {
  return (
    <section className="request-context" aria-label="Next request context">
      <span className="context-lead">
        {intent === "task" ? "Task context" : "Ask context"}
      </span>
      {intent === "task" && (
        <span>
          <Icon name="repo" size={13} />
          {projects.length > 2 ? (
            <>
              <span className="context-primary-project">{projects[0]}</span>
              <span className="context-extra-projects">
                +{projects.length - 1} more
              </span>
            </>
          ) : (
            projects.join(" · ") || "No repository selected"
          )}
        </span>
      )}
      <span>
        <Icon name="models" size={13} />
        {route === "auto" ? "Automatic routing" : model}
      </span>
      {effort && (
        <span>
          <Icon name="pulse" size={13} />
          {effort} effort{fast ? " · Fast" : ""}
        </span>
      )}
    </section>
  );
}
