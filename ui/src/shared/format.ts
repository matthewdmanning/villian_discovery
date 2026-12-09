/** Milliseconds in one day. */
export const DAY_MS = 86_400_000;

/** Display names for media formats that Libby, Fable and sync editions report. */
export const FORMAT_LABELS = { audiobook: "Audiobook", ebook: "Ebook", magazine: "Magazine" } as const;

/** Edition formats add print, which only sync match pickers show. */
export const EDITION_FORMAT_LABELS = { ...FORMAT_LABELS, print: "Physical book" } as const;

/** Label a Libby media type id; an unknown type is shown as it is. */
export function formatLabel(type: string): string {
  const key = type.toLowerCase();
  return Object.hasOwn(EDITION_FORMAT_LABELS, key)
    ? EDITION_FORMAT_LABELS[key as keyof typeof EDITION_FORMAT_LABELS]
    : type;
}

/** Compact format symbols also work in native select options. */
export const FORMAT_ICONS: Record<string, string> = { ebook: "📖", audiobook: "🎧", magazine: "📰" };
export function formatIcon(type: string): string {
  return FORMAT_ICONS[type.toLowerCase()] ?? formatLabel(type);
}
