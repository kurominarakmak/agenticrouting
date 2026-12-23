import { useReducer, useRef, type SetStateAction } from "react";

export type Workflow = "single" | "team" | "local" | "answer";
export interface RevisionTarget {
  id: string;
  conversation: string;
  repo: string;
  title: string;
  revision: number;
  workflow: string;
}
export interface ComposerDraft {
  prompt: string;
  intent: "ask" | "task";
  workflow: Workflow;
  repo: string;
  additionalRepos: string[];
  projectDependencies: Record<string, string>;
  projectInstructions: Record<string, string>;
  route: string;
  model: string;
  customModel: boolean;
  effort: string;
  fast: boolean;
  revision: RevisionTarget | null;
}
const fresh = (): ComposerDraft => ({
  prompt: "",
  intent: "ask",
  workflow: "single",
  repo: "",
  additionalRepos: [],
  projectDependencies: {},
  projectInstructions: {},
  route: "auto",
  model: "",
  customModel: false,
  effort: "",
  fast: false,
  revision: null,
});

/** In-memory only. A new authenticated workspace has a new book; server configuration is never copied into storage. */
export class ConversationDrafts {
  private readonly entries = new Map<string, ComposerDraft>();

  read(id: string): ComposerDraft {
    let draft = this.entries.get(id);
    if (!draft) {
      draft = fresh();
      this.entries.set(id, draft);
    }
    return draft;
  }

  update(id: string, fields: Partial<ComposerDraft>): ComposerDraft {
    const previous = this.read(id);
    if (
      (Object.keys(fields) as (keyof ComposerDraft)[]).every((k) =>
        Object.is(previous[k], fields[k]),
      )
    )
      return previous;
    const draft = { ...previous, ...fields };
    this.entries.set(id, draft);
    return draft;
  }

  /** The HTTP result may belong to a view the operator has left. It never changes active navigation. */
  settle(
    source: string,
    target: string,
    submitted: ComposerDraft,
    stillHere: boolean,
  ) {
    const current = this.read(source);
    const completed = (
      draft: ComposerDraft,
      changed: boolean,
    ): ComposerDraft => ({
      ...draft,
      prompt: changed ? draft.prompt : "",
      revision:
        submitted.revision &&
        draft.revision?.id === submitted.revision.id &&
        draft.revision.revision === submitted.revision.revision
          ? null
          : draft.revision,
    });
    if (source === target) {
      this.entries.set(target, completed(current, current !== submitted));
      return;
    }
    // A new chat acquired its server ID. Transfer a newer draft only when that composer
    // still owns the reply; otherwise leave the anonymous composer and any visited target alone.
    if (stillHere) {
      this.entries.set(target, completed(current, current !== submitted));
      this.entries.delete(source);
    } else {
      if (!this.entries.has(target))
        this.entries.set(target, completed(submitted, false));
      if (current === submitted) this.entries.delete(source);
    }
  }
}

export function useConversationDrafts(initialOwner: string) {
  const bookRef = useRef<ConversationDrafts | null>(null);
  if (!bookRef.current) bookRef.current = new ConversationDrafts();
  const book = bookRef.current;
  const owner = useRef(initialOwner);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  function field<K extends keyof ComposerDraft>(key: K) {
    return (next: SetStateAction<ComposerDraft[K]>) => {
      const id = owner.current,
        prev = book.read(id);
      const value =
        typeof next === "function"
          ? (next as (old: ComposerDraft[K]) => ComposerDraft[K])(prev[key])
          : next;
      if (!Object.is(value, prev[key])) {
        book.update(id, { [key]: value });
        redraw();
      }
    };
  }
  return {
    book,
    field,
    active: () => book.read(owner.current),
    choose: (id: string) => {
      owner.current = id;
    },
    settle: (
      source: string,
      target: string,
      submitted: ComposerDraft,
      visible: boolean,
    ) => {
      book.settle(source, target, submitted, visible);
      redraw();
    },
  };
}
