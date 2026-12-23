import { BrandMark, Icon, type IconName } from "../components/System";
import { Button } from "../vendor/Button";
type PromptKind = "ask" | "task";
const starters: {
  icon: IconName;
  label: string;
  detail: string;
  kind: PromptKind;
  text: string;
}[] = [
  {
    icon: "knowledge",
    label: "Explore a question",
    detail: "Ask in this chat",
    kind: "ask",
    text: "Help me understand ",
  },
  {
    icon: "branch",
    label: "Plan a change",
    detail: "Prepare a repository task",
    kind: "task",
    text: "Plan and implement ",
  },
];
export function ChatWelcome({
  intent,
  start,
}: {
  intent: PromptKind;
  start: (k: PromptKind, draft: string) => void;
}) {
  return (
    <div className="chat-welcome">
      <div className="welcome-heading">
        <BrandMark large />
        <div>
          <span className="eyebrow">Syntropic workspace</span>
          <h1>
            {intent === "ask"
              ? "What are we working on?"
              : "What should your agents build?"}
          </h1>
        </div>
      </div>
      <p>
        {intent === "ask"
          ? "Think through a question here, or turn a change into a task your agents can carry out."
          : "Choose a repository, then describe the outcome. You can follow the work and review its evidence here."}
      </p>
      <div className="starter-row">
        {starters.map((s) => (
          <Button
            key={s.kind}
            className="starter"
            onClick={() => start(s.kind, s.text)}
          >
            <span className="icon-tile">
              <Icon name={s.icon} />
            </span>
            <span>
              <strong>{s.label}</strong>
              <small>{s.detail}</small>
            </span>
            <Icon name="upRight" size={14} />
          </Button>
        ))}
      </div>
    </div>
  );
}
