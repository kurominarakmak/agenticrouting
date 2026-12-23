import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Modal } from "./System";
const compactQuery = "(max-width: 680px), (max-height: 460px)";
type Props = {
  className: string;
  title: string;
  label?: string;
  description?: string;
  hint?: string;
  summary: ReactNode;
  children: ReactNode;
  detailsRef?: RefObject<HTMLDetailsElement>;
  lazy?: boolean;
};

/** Keep native disclosure semantics when anchored; use a focus-contained sheet when the viewport cannot accommodate one. */
export function ComposerPicker({
  className,
  title,
  label,
  description,
  hint,
  summary,
  children,
  detailsRef,
  lazy = false,
}: Props) {
  const fallback = useRef<HTMLDetailsElement>(null),
    ref = detailsRef || fallback;
  const [open, setOpen] = useState(false),
    [compact, setCompact] = useState(
      () => window.matchMedia(compactQuery).matches,
    );
  useEffect(() => {
    const m = window.matchMedia(compactQuery);
    const onChange = () => setCompact(m.matches);
    m.addEventListener("change", onChange);
    return () => m.removeEventListener("change", onChange);
  }, []);
  function close(focus = true) {
    if (ref.current) ref.current.open = false;
    setOpen(false);
    if (focus)
      requestAnimationFrame(() =>
        ref.current?.querySelector("summary")?.focus(),
      );
  }
  return (
    <details
      ref={ref}
      className={className}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      onKeyDown={(e) => {
        if (e.key === "Escape" && ref.current?.open) {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      onBlur={(e) => {
        if (
          !compact &&
          e.relatedTarget &&
          !e.currentTarget.contains(e.relatedTarget)
        )
          close(false);
      }}
    >
      <summary aria-label={label} aria-describedby={description} title={hint}>
        {summary}
      </summary>
      {compact
        ? open
          ? createPortal(
              <Modal title={title} kind="picker-sheet" close={close}>
                {children}
              </Modal>,
              document.body,
            )
          : null
        : !lazy || open
          ? children
          : null}
    </details>
  );
}
