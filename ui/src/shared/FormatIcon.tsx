import { BookOpen, Headphones, Newspaper } from "lucide-react";
import { formatLabel } from "./format.ts";

/** Render known formats consistently and retain unknown formats as readable text. */
export function FormatIcon({ type }: { type: string }) {
  const Icon = ({ ebook: BookOpen, audiobook: Headphones, magazine: Newspaper } as Record<string, typeof BookOpen>)[
    type.toLowerCase()
  ];
  if (!Icon) return <>{formatLabel(type)}</>;
  return (
    <Icon className="inline-block size-4 align-text-bottom" role="img" aria-label={formatLabel(type)}>
      <title>{formatLabel(type)}</title>
    </Icon>
  );
}
