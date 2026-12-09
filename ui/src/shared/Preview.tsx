import { useId, useState } from "react";

/** Keep the first row visible and expose the remainder with one consistent control. */
export function usePreview<T>(rows: readonly T[], label: string) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const extra = Math.max(0, rows.length - 1);
  return {
    id,
    visible: expanded ? rows : rows.slice(0, 1),
    control: extra > 0 && (
      <button
        type="button"
        className="link min-h-11 text-sm font-semibold"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? "Fewer" : "More"} {label} ({extra} additional)
      </button>
    ),
  };
}
