export function isEmptyHtml(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed === "") return true;
  const withoutTags = trimmed
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .trim();
  return withoutTags === "";
}

/**
 * Preserves user-entered line breaks across editors, storefront and receipts:
 * - Empty paragraphs (created by Enter/Enter) become a visible <br> line.
 * - Literal newlines in text content become <br>.
 */
export function normalizeRichHtml(html: string): string {
  return html
    .replace(/<p>((?:\s|&nbsp;)*)<\/p>/gi, "<p><br></p>")
    .replace(/(^|>)([^<]+)(?=<|$)/g, (_match, before: string, text: string) =>
      before + text.replace(/\r\n|\r|\n/g, "<br>")
    );
}
