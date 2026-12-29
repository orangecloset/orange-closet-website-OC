export type DescriptionSection = {
  title: string;
  body: string;
};

function normalizePlainText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function htmlToPlainText(html: string): string {
  const source = typeof html === "string" ? html : "";
  if (!source.trim()) return "";

  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(source, "text/html");
    doc.querySelectorAll("br").forEach((node) => node.replaceWith("\n"));
    doc.querySelectorAll("li").forEach((node) => {
      node.insertBefore(doc.createTextNode("• "), node.firstChild);
    });
    doc
      .querySelectorAll("p, div, h1, h2, h3, h4, h5, h6, li, blockquote, pre, tr")
      .forEach((node) => node.append("\n"));
    return normalizePlainText(doc.body.textContent ?? "");
  }

  const text = source
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
  return normalizePlainText(text);
}

export function descriptionSections(value: unknown): DescriptionSection[] | null {
  const items = Array.isArray(value) ? value : value && typeof value === "object" ? [value] : null;
  if (!items) return null;

  const sections: DescriptionSection[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    if (typeof record.body !== "string") return null;
    if (record.title !== undefined && typeof record.title !== "string") return null;
    sections.push({
      title: typeof record.title === "string" ? record.title.trim() : "",
      body: record.body,
    });
  }
  return sections;
}

export function formatDescriptionSections(sections: DescriptionSection[]): string {
  if (sections.length === 0) return "—";
  return sections
    .map((section) => {
      const body = htmlToPlainText(section.body);
      if (section.title && body) return `${section.title}: ${body}`;
      return section.title || body || "—";
    })
    .join("\n\n");
}
