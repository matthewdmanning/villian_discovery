/** How a review reached Fable: typed into its review box, copied for the user to paste, or neither. */
export type ReviewDelivery = "pasted" | "copied" | "manual";
/** Open a Fable book page and hand it the review text. */
export type PostReview = (pageUrl: string, text: string) => Promise<ReviewDelivery>;

/** Use this function outside the extension: copy the review and open the book's Fable page in a new tab. */
export async function copyAndOpen(pageUrl: string, text: string): Promise<ReviewDelivery> {
  const copied = navigator.clipboard
    ? await navigator.clipboard.writeText(text).then(
        () => true,
        () => false,
      )
    : false;
  window.open(pageUrl, "_blank", "noopener,noreferrer");
  return copied ? "copied" : "manual";
}
