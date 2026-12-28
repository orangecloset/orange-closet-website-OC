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

function imageLocations(colors: unknown): Map<string, string[]> {
  const locations = new Map<string, string[]>();
  if (!Array.isArray(colors)) return locations;

  for (const [colorIndex, rawColor] of colors.entries()) {
    const color = asRecord(rawColor);
    const colorName =
      typeof color.name === "string" && color.name.trim()
        ? color.name.trim()
        : `Color ${colorIndex + 1}`;
    locations.set(`${colorName}::color`, stringArray(color.images));

    if (!Array.isArray(color.sizes)) continue;
    for (const rawSize of color.sizes) {
      const size = asRecord(rawSize);
      if (typeof size.size !== "string") continue;
      locations.set(`${colorName}::${size.size}`, stringArray(size.images));
    }
  }
  return locations;
}

function variantDetails(colors: unknown): unknown[] {
  if (!Array.isArray(colors)) return [];
  return colors.map((rawColor) => {
    const color = asRecord(rawColor);
    return {
      name: color.name ?? null,
      hex: color.hex ?? null,
      hexes: color.hexes ?? null,
      sizes: Array.isArray(color.sizes)
        ? color.sizes.map((rawSize) => {
            const size = asRecord(rawSize);
            return { size: size.size ?? null };
          })
        : [],
    };
  });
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
    ["categoryLabel", "subcategory label"],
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

  pushIfChanged(
    changes,
    "variants",
    "color and variant details",
    variantDetails(beforeRecord.colors),
    variantDetails(afterRecord.colors)
  );

  const oldImages = imageLocations(beforeRecord.colors);
  const newImages = imageLocations(afterRecord.colors);
  const locations = new Set([...oldImages.keys(), ...newImages.keys()]);
  for (const key of locations) {
    const oldValue = oldImages.get(key) ?? [];
    const newValue = newImages.get(key) ?? [];
    if (stableJson(oldValue) === stableJson(newValue)) continue;
    const separator = key.indexOf("::");
    const colorName = key.slice(0, separator);
    const size = key.slice(separator + 2);
    const location = size === "color" ? colorName : `${colorName} / ${size}`;
    const newContainsOld = oldValue.every((image) => newValue.includes(image));
    const oldContainsNew = newValue.every((image) => oldValue.includes(image));
    const kind =
      newValue.length > oldValue.length && newContainsOld
        ? "image_added"
        : oldValue.length > newValue.length && oldContainsNew
          ? "image_removed"
          : oldValue.length === 0
            ? "image_added"
            : newValue.length === 0
              ? "image_removed"
              : "image_replaced";
    changes.push({
      field: "images",
      label: "images",
      kind,
      location,
      oldValue,
      newValue,
    });
  }

  return changes;
}

export function summarizeProductActivity(changes: ProductActivityChange[]): string {
  const updatedFields = changes
    .filter((change) => change.kind === "updated")
    .map((change) => change.label);
  const clauses: string[] = [];
  if (updatedFields.length > 0) {
    clauses.push(`Updated ${joinLabels(updatedFields)}`);
  }
  for (const change of changes) {
    if (change.kind === "updated") continue;
    const verb =
      change.kind === "image_added"
        ? "Added"
        : change.kind === "image_removed"
          ? "Removed"
          : "Replaced";
    clauses.push(`${verb} image for ${change.location}`);
  }
  return clauses.join("; ") || "Updated product";
}

function joinLabels(labels: string[]): string {
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  const last = labels[labels.length - 1];
  return `${labels.slice(0, -1).join(", ")}, and ${last}`;
}
