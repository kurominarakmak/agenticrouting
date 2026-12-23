import { useState, type InputHTMLAttributes } from "react";
type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "onBlur" | "defaultValue" | "type"
> & {
  items: readonly string[];
  onItemsChange: (items: string[]) => void;
};
const split = (value: string) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
const equal = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

/** Keep the operator's literal editing buffer/caret, while the form always holds typed items.
 * Canonicalize only on blur; explicit discard or externally replaced values remain authoritative.
 */
export function CommaListInput({ items, onItemsChange, ...input }: Props) {
  const [raw, setRaw] = useState<string | null>(null);
  const value =
    raw !== null && equal(split(raw), items) ? raw : items.join(", ");
  return (
    <input
      {...input}
      type="text"
      value={value}
      onChange={(event) => {
        const next = event.currentTarget.value;
        setRaw(next);
        onItemsChange(split(next));
      }}
      onBlur={() => setRaw(null)}
    />
  );
}
