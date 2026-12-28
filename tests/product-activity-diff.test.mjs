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
  ["name", "price", "sections", "images", "images"]
);
assert.deepEqual(
  changes.filter((change) => change.field === "images").map((change) => change.kind),
  ["image_replaced", "image_removed"]
);
const summary = summarizeProductActivity(changes);
assert.match(summary, /Updated product name, price, and description/);
assert.match(summary, /Replaced image for Red/);
assert.match(summary, /Removed image for Red \/ Small/);

const addedImage = diffProductActivity(
  { colors: [{ name: "Blue", images: ["blue-1.jpg"] }] },
  { colors: [{ name: "Blue", images: ["blue-1.jpg", "blue-2.jpg"] }] }
);
assert.equal(addedImage[0]?.kind, "image_added");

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
