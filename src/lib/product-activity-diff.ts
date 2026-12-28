export type ProductActivityChange = {
  field: string;
  label: string;
  kind: "updated" | "image_added" | "image_replaced" | "image_removed";
  location?: string;
  oldValue: unknown;
  newValue: unknown;
};

export type ProductAuditSnapshot = object;

function stableJson(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.length > 0)
    : [];
}

type ColorEntry = {
  index: number;
  record: Record<string, unknown>;
  rawName: string;
  name: string;
};

function colorEntries(colors: unknown): ColorEntry[] {
  if (!Array.isArray(colors)) return [];
  const entries: ColorEntry[] = [];
  for (const [index, rawColor] of colors.entries()) {
    const record = asRecord(rawColor);
    const rawName = typeof record.name === "string" ? record.name.trim() : "";
    entries.push({
      index,
      record,
      rawName,
      name: rawName || `Color ${index + 1}`,
    });
  }
  return entries;
}

function matchColorEntries(
  before: ColorEntry[],
  after: ColorEntry[]
): Array<{ before?: ColorEntry; after?: ColorEntry }> {
  const matchedBefore = new Set<number>();
  const matchedAfter = new Set<number>();
  const pairs: Array<{ before?: ColorEntry; after?: ColorEntry }> = [];

  for (const next of after) {
    if (!next.rawName) continue;
    const oldIndex = before.findIndex(
      (entry, index) => !matchedBefore.has(index) && entry.rawName === next.rawName
    );
    if (oldIndex === -1) continue;
    matchedBefore.add(oldIndex);
    matchedAfter.add(next.index);
    pairs.push({ before: before[oldIndex], after: next });
  }

  for (const next of after) {
    if (matchedAfter.has(next.index)) continue;
    const oldIndex = before.findIndex(
      (entry, index) => !matchedBefore.has(index) && entry.index === next.index
    );
    matchedAfter.add(next.index);
    if (oldIndex === -1) {
      pairs.push({ after: next });
    } else {
      matchedBefore.add(oldIndex);
      pairs.push({ before: before[oldIndex], after: next });
    }
  }

  for (const previous of before) {
    if (!matchedBefore.has(previous.index)) {
      pairs.push({ before: previous });
    }
  }

  return pairs;
}

function colorPalette(record: Record<string, unknown>): string[] {
  const hexes = stringArray(record.hexes);
  if (hexes.length > 0) return hexes;
  return typeof record.hex === "string" && record.hex ? [record.hex] : [];
}

function colorSizeNames(record: Record<string, unknown>): string[] {
  if (!Array.isArray(record.sizes)) return [];
  const names: string[] = [];
  for (const rawSize of record.sizes) {
    const size = asRecord(rawSize);
    if (typeof size.size === "string" && size.size.trim()) names.push(size.size.trim());
  }
  return names;
}

function formatColorEntry(entry: ColorEntry): string {
  const palette = colorPalette(entry.record);
  const sizes = colorSizeNames(entry.record);
  const parts: string[] = [];
  if (palette.length > 0) parts.push(palette.join(", "));
  if (sizes.length > 0) parts.push(sizes.join(", "));
  return parts.length > 0 ? `${entry.name} (${parts.join(" · ")})` : entry.name;
}

function variantLabel(base: string, colorName: string): string {
  return `${base} · ${colorName}`;
}

function pushIfChanged(
  changes: ProductActivityChange[],
  field: string,
  label: string,
  oldValue: unknown,
  newValue: unknown
): void {
  if (stableJson(oldValue) === stableJson(newValue)) return;
  changes.push({ field, label, kind: "updated", oldValue, newValue });
}

type ColorImageEntry = {
  key: string;
  location: string;
  images: string[];
};

function colorImageEntries(entry: ColorEntry): ColorImageEntry[] {
  const result: ColorImageEntry[] = [
    {
      key: "color",
      location: entry.name,
      images: stringArray(entry.record.images),
    },
  ];
  if (!Array.isArray(entry.record.sizes)) return result;
  entry.record.sizes.forEach((rawSize, index) => {
    const size = asRecord(rawSize);
    const sizeName =
      typeof size.size === "string" && size.size.trim() ? size.size.trim() : `Size ${index + 1}`;
    result.push({
      key: `size:${index}`,
      location: `${entry.name} / ${sizeName}`,
      images: stringArray(size.images),
    });
  });
  return result;
}

export function diffProductActivity(
  before: ProductAuditSnapshot,
  after: ProductAuditSnapshot
): ProductActivityChange[] {
  const changes: ProductActivityChange[] = [];
  const beforeRecord = asRecord(before);
  const afterRecord = asRecord(after);
  const fields: Array<[string, string]> = [
    ["name", "product name"],
    ["brand", "brand"],
    ["itemCode", "item code"],
    ["type", "category"],
    ["category", "subcategory"],
    ["price", "price"],
    ["compareAtPrice", "compare-at price"],
    ["sizes", "sizes"],
    ["status", "status"],
    ["sections", "description"],
    ["sectionsOpen", "description display setting"],
  ];

  for (const [field, label] of fields) {
    pushIfChanged(
      changes,
      field,
      label,
      beforeRecord[field] ?? null,
      afterRecord[field] ?? null
    );
  }

  const colorPairs = matchColorEntries(
    colorEntries(beforeRecord.colors),
    colorEntries(afterRecord.colors)
  );

  for (const pair of colorPairs) {
    const previous = pair.before;
    const next = pair.after;
    if (previous && next) {
      const displayName = next.name || previous.name;
      if (previous.rawName !== next.rawName) {
        pushIfChanged(
          changes,
          "colors",
          "color name",
          previous.rawName || null,
          next.rawName || null
        );
      }

      const oldPalette = colorPalette(previous.record);
      const newPalette = colorPalette(next.record);
      if (stableJson(oldPalette) !== stableJson(newPalette)) {
        if (oldPalette.length <= 1 && newPalette.length <= 1) {
          pushIfChanged(
            changes,
            "colors",
            variantLabel("color hex", displayName),
            oldPalette[0] ?? null,
            newPalette[0] ?? null
          );
        } else {
          pushIfChanged(
            changes,
            "colors",
            variantLabel("color shades", displayName),
            oldPalette,
            newPalette
          );
        }
      }

      const oldSizes = colorSizeNames(previous.record);
      const newSizes = colorSizeNames(next.record);
      if (stableJson(oldSizes) !== stableJson(newSizes)) {
        pushIfChanged(
          changes,
          "colors",
          variantLabel("sizes", displayName),
          oldSizes,
          newSizes
        );
      }
    } else if (next) {
      changes.push({
        field: "colors",
        label: `color added · ${next.name}`,
        kind: "updated",
        oldValue: null,
        newValue: formatColorEntry(next),
      });
    } else if (previous) {
      changes.push({
        field: "colors",
        label: `color removed · ${previous.name}`,
        kind: "updated",
        oldValue: formatColorEntry(previous),
        newValue: null,
      });
    }
  }

  for (const pair of colorPairs) {
    const oldEntries = pair.before ? colorImageEntries(pair.before) : [];
    const newEntries = pair.after ? colorImageEntries(pair.after) : [];
    const keys = new Set([...oldEntries.map((entry) => entry.key), ...newEntries.map((entry) => entry.key)]);

    for (const key of keys) {
      const oldEntry = oldEntries.find((entry) => entry.key === key);
      const newEntry = newEntries.find((entry) => entry.key === key);
      const oldValue = oldEntry?.images ?? [];
      const newValue = newEntry?.images ?? [];
      const removed = oldValue.filter((image) => !newValue.includes(image));
      const added = newValue.filter((image) => !oldValue.includes(image));
      if (removed.length === 0 && added.length === 0) continue;
      const location = newEntry?.location ?? oldEntry?.location ?? "images";

      if (removed.length > 0) {
        changes.push({
          field: "images",
          label: "images",
          kind: "image_removed",
          location,
          oldValue: removed,
          newValue: [],
        });
      }
      if (added.length > 0) {
        changes.push({
          field: "images",
          label: "images",
          kind: "image_added",
          location,
          oldValue: [],
          newValue: added,
        });
      }
    }
  }

  return changes;
}

export function summarizeProductActivity(_changes: ProductActivityChange[]): string {
  const count = _changes.length;
  return `Updated product (${count} change${count === 1 ? "" : "s"})`;
}
