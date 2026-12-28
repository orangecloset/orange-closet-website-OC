import assert from "node:assert/strict";
import {
  diffProductActivity,
  summarizeProductActivity,
} from "../src/lib/product-activity-diff.ts";

const before = {
  name: "Everyday Bag",
  price: "₱100",
  sections: [{ title: "Details", body: "Old description" }],
  colors: [
    {
      name: "Red",
      hex: "#ff0000",
      images: ["red-1.jpg"],
      sizes: [{ size: "Small", stock: 3, images: ["red-small-old.jpg"] }],
    },
  ],
};

const after = {
  ...before,
  name: "Everyday Tote",
  price: "₱120",
  sections: [{ title: "Details", body: "New description" }],
  colors: [
    {
      name: "Red",
      hex: "#ff0000",
      images: ["red-2.jpg"],
      sizes: [{ size: "Small", stock: 5, images: [] }],
    },
  ],
};

const changes = diffProductActivity(before, after);
assert.deepEqual(
  changes.map((change) => change.field),
  ["name", "price", "sections", "images", "images", "images"]
);
assert.deepEqual(
  changes.filter((change) => change.field === "images").map((change) => change.kind),
  ["image_removed", "image_added", "image_removed"]
);
assert.deepEqual(changes.find((change) => change.kind === "image_added")?.newValue, [
  "red-2.jpg",
]);
const summary = summarizeProductActivity(changes);
assert.equal(summary, "Updated product (6 changes)");

const categoryChanges = diffProductActivity(
  { type: "bags", category: "totes", categoryLabel: "Totes" },
  { type: "bags", category: "crossbody", categoryLabel: "Crossbody" }
);
assert.deepEqual(categoryChanges.map((change) => change.field), ["category"]);
assert.equal(categoryChanges[0]?.label, "subcategory");

const addedImage = diffProductActivity(
  { colors: [{ name: "Blue", images: ["blue-1.jpg"] }] },
  { colors: [{ name: "Blue", images: ["blue-1.jpg", "blue-2.jpg"] }] }
);
assert.equal(addedImage[0]?.kind, "image_added");
assert.deepEqual(addedImage[0]?.newValue, ["blue-2.jpg"]);

const colorRename = diffProductActivity(
  {
    colors: [
      {
        name: "Default",
        hex: "#e5e7eb",
        images: ["a.jpg", "b.jpg"],
        sizes: [{ size: "One Size", images: ["c.jpg"] }],
      },
    ],
  },
  {
    colors: [
      {
        name: "Defaultj",
        hex: "#b5b9bf",
        images: ["a.jpg", "b.jpg"],
        sizes: [{ size: "One Size", images: ["c.jpg"] }],
      },
    ],
  }
);
assert.deepEqual(
  colorRename.map((change) => change.label),
  ["color name", "color hex · Defaultj"]
);
assert.equal(colorRename.some((change) => change.field === "images"), false);
assert.deepEqual(colorRename.map((change) => change.newValue), ["Defaultj", "#b5b9bf"]);

const stockOnly = diffProductActivity(before, {
  ...before,
  colors: [
    {
      ...before.colors[0],
      sizes: [{ size: "Small", stock: 4, images: ["red-small-old.jpg"] }],
    },
  ],
});
assert.deepEqual(stockOnly, []);

const reorderedKeys = diffProductActivity(
  { name: "Bag", price: "100", sections: [{ title: "Details", body: "Same" }] },
  { sections: [{ body: "Same", title: "Details" }], price: "100", name: "Bag" }
);
assert.deepEqual(reorderedKeys, []);

console.log("PASS product activity field, image, stock-exclusion, and no-op diffs");
