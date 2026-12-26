import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { GripVertical, Package, Plus, SwatchBook, Upload, X } from "lucide-react";
import { arrayMove } from "@dnd-kit/sortable";
import { useToast } from "../store/toastContext";
import { useCms } from "../store/cmsContext";
import { apiErrorMessage } from "../lib/api";
import type { CmsProduct, ProductStatus } from "../../data/store-types";
import { colorSwatchCss } from "../../data/products";
import { Button, Container, Header, Input, Label, Select, Switch, Tabs } from "./ui";
import { UploadButton } from "./UploadButton";
import { StockAdjustModal } from "./StockAdjustModal";
import { SortableList, DndContainer, SortableItems, DragHandle } from "./SortableList";
import { RichTextEditor } from "./RichTextEditor";
import { isEmptyHtml } from "../../lib/richText";

function normalizeHex(value: string): string {
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  if (!m) return "#e5e7eb";
  let digits = m[1];
  if (digits.length === 3) {
    digits = digits.split("").map((d) => d + d).join("");
  }
  return `#${digits.toLowerCase()}`;
}

type ColorInput = {
  id: string;
  name: string;
  hexes: string[];
  images: string[];
  /** Ordered size labels for this colour; empty means sold without a size selector (One Size). */
  sizes: string[];
  stockBySize: Record<string, string>;
  sizeImages: Record<string, string[]>;
};

const MAX_STOCK = 500_000;

let nextColorId = 0;
const makeColorId = () => `color-${++nextColorId}`;

function parseStockValue(raw: string | undefined): number {
  const trimmed = (raw ?? "").trim();
  const parsed = Number(trimmed);
  return trimmed === "" || !Number.isFinite(parsed)
    ? 0
    : Math.min(MAX_STOCK, Math.max(0, Math.floor(parsed)));
}

function defaultStockBySize(sizes: string[]): Record<string, string> {
  const stockBySize: Record<string, string> = {};
  (sizes.length > 0 ? sizes : ["One Size"]).forEach((size) => {
    stockBySize[size] = "1";
  });
  return stockBySize;
}

function duplicateKeys(values: string[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  values.forEach((value) => {
    const key = value.trim().toLowerCase();
    if (seen.has(key)) duplicates.add(key);
    else seen.add(key);
  });
  return duplicates;
}

export function ProductFormInner({ editing }: { editing?: CmsProduct }) {
  const { productId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { types, settings, addProduct, updateProduct } = useCms();
  const { showToast } = useToast();

  const presetType = searchParams.get("type") ?? undefined;

  const [name, setName] = useState(editing?.name ?? "");
  const [brand, setBrand] = useState(editing?.brand ?? "BRAND X");
  const [itemCode, setItemCode] = useState(editing?.itemCode ?? "");
  const [type, setType] = useState<string>(editing?.type ?? presetType ?? "bags");
  const [category, setCategory] = useState(editing?.category ?? "");
  const [price, setPrice] = useState(editing?.price ?? "₱");
  const [compareAtPrice, setCompareAtPrice] = useState(editing?.compareAtPrice ?? "");
  const [sections, setSections] = useState<{ id: string; title: string; body: string }[]>(() => [
    ...(editing?.sections ?? []).map((s, i) => ({ id: `sec-${Date.now()}-${i}`, title: s.title, body: s.body })),
  ]);
  const [sectionsOpen, setSectionsOpen] = useState(editing?.sectionsOpen ?? true);
  const [sizeDrafts, setSizeDrafts] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<ProductStatus>(editing?.status ?? "active");
  const [activeTab, setActiveTab] = useState("general");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [stockProduct, setStockProduct] = useState<CmsProduct | null>(editing ?? null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const [colors, setColors] = useState<ColorInput[]>(
    editing?.colors.length
      ? editing.colors.map((c) => {
          const stockBySize: Record<string, string> = {};
          const sizeImages: Record<string, string[]> = {};
          const rawSizes = c.sizes ?? [];
          const colorSizes: string[] = [];
          rawSizes.forEach((vs) => {
            const stock = Number(vs.stock);
            stockBySize[vs.size] =
              Number.isFinite(stock) && stock !== 0 ? String(stock) : "";
            const variantImages = (vs.images ?? []).filter((img) => img.trim());
            if (variantImages.length > 0) sizeImages[vs.size] = variantImages;
            // A lone "One Size" entry is the implicit no-selector variant.
            const implicitOneSize = rawSizes.length === 1 && vs.size === "One Size";
            if (!implicitOneSize && vs.size.trim()) colorSizes.push(vs.size);
          });
          const hexes =
            c.hexes && c.hexes.length > 0 ? [...c.hexes] : [c.hex];
          const images = c.images.filter((img) => img.trim());
          return {
            id: makeColorId(),
            name: c.name,
            hexes,
            images: images.length > 0 ? images : [""],
            sizes: colorSizes,
            stockBySize,
            sizeImages,
          };
        })
      : [
          {
            id: makeColorId(),
            name: "Default",
            hexes: ["#e5e7eb"],
            images: [""],
            sizes: [],
            stockBySize: defaultStockBySize([]),
            sizeImages: {},
          },
        ]
  );

  useEffect(() => {
    if (!previewImage) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewImage(null);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [previewImage]);

  const typeInfo = types.find((t) => t.slug === type);
  const categories = useMemo(() => typeInfo?.categories ?? [], [typeInfo]);
  const isEditing = Boolean(editing);

  const colorNameKeys = colors.map((c, i) =>
    (c.name.trim() || (i === 0 ? "Default" : `Color ${i + 1}`)).toLowerCase()
  );
  const duplicateColorNames = duplicateKeys(colorNameKeys);
  const hasDuplicateColorSizes = colors.some((c) => duplicateKeys(c.sizes).size > 0);

  const stockGroups = useMemo(() => {
    const savedKeys = isEditing
      ? new Set(
          (editing?.colors ?? []).flatMap((color) =>
            (color.sizes ?? []).map((variant) => `${color.name}::${variant.size}`)
          )
        )
      : null;

    return colors.map((color, index) => ({
      name: color.name || `Color ${index + 1}`,
      hexes: color.hexes.map(normalizeHex),
      colorIndex: index,
      rows: (color.sizes.length > 0 ? color.sizes : ["One Size"]).map((size) => ({
        size,
        value: color.stockBySize[size] ?? "",
        editable: !savedKeys || !savedKeys.has(`${color.name}::${size}`),
      })),
    }));
  }, [isEditing, editing, colors]);

  const setColor = (index: number, patch: Partial<ColorInput>) => {
    setColors((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  };

  const setStockBySize = (colorIndex: number, size: string, value: string) => {
    setColors((prev) => prev.map((c, i) => i === colorIndex ? { ...c, stockBySize: { ...c.stockBySize, [size]: value } } : c));
  };

  const handleStockSaved = (updated: CmsProduct | null) => {
    setStockProduct(updated);
    if (!updated) return;

    setColors((prev) =>
      prev.map((color) => {
        const fresh = updated.colors.find((item) => item.name === color.name);
        if (!fresh) return color;
        const stockBySize: Record<string, string> = { ...color.stockBySize };
        (fresh.sizes ?? []).forEach((variant) => {
          const stock = Number(variant.stock);
          stockBySize[variant.size] =
            Number.isFinite(stock) && stock !== 0 ? String(stock) : "";
        });
        return { ...color, stockBySize };
      })
    );
  };

  const addColor = () => {
    setColors((prev) => {
      // New colours start with the same size list as the first colour (still editable per colour).
      const templateSizes = prev[0]?.sizes ?? [];
      return [
        ...prev,
        {
          id: makeColorId(),
          name: "",
          hexes: ["#e5e7eb"],
          images: [""],
          sizes: [...templateSizes],
          stockBySize: defaultStockBySize(templateSizes),
          sizeImages: {},
        },
      ];
    });
  };

  const setVariantColor = (colorIndex: number, hexIndex: number, value: string) => {
    setColors((prev) => prev.map((c, i) => {
      if (i !== colorIndex) return c;
      const hexes = [...c.hexes];
      hexes[hexIndex] = value;
      return { ...c, hexes };
    }));
  };

  const addColorToVariant = (colorIndex: number) => {
    setColors((prev) => prev.map((c, i) =>
      i === colorIndex && c.hexes.length < 3 ? { ...c, hexes: [...c.hexes, "#e5e7eb"] } : c
    ));
  };

  const removeColorFromVariant = (colorIndex: number, hexIndex: number) => {
    if (colors[colorIndex]?.hexes.length <= 1) return;
    setColors((prev) => prev.map((c, i) =>
      i === colorIndex
        ? { ...c, hexes: c.hexes.filter((_, j) => j !== hexIndex) }
        : c
    ));
  };

  const removeColor = (index: number) => {
    if (colors.length <= 1) return;
    setColors(colors.filter((_, i) => i !== index));
  };

  const removeImageFromColor = (colorIndex: number, imageIndex: number) => {
    setColors((prev) => prev.map((c, i) => {
      if (i !== colorIndex) return c;
      const images = c.images.filter((_, j) => j !== imageIndex);
      return { ...c, images: images.length > 0 ? images : [""] };
    }));
  };

  const addSizeImage = (colorIndex: number, size: string, url: string) => {
    const trimmed = url.trim();
    if (!trimmed) return;
    setColors((prev) =>
      prev.map((c, i) => {
        if (i !== colorIndex) return c;
        const existing = c.sizeImages[size] ?? [];
        if (existing.includes(trimmed)) return c;
        return {
          ...c,
          sizeImages: { ...c.sizeImages, [size]: [...existing, trimmed] },
        };
      })
    );
  };

  const removeSizeImage = (colorIndex: number, size: string, imageIndex: number) => {
    setColors((prev) =>
      prev.map((c, i) => {
        if (i !== colorIndex) return c;
        const existing = c.sizeImages[size] ?? [];
        const next = existing.filter((_, j) => j !== imageIndex);
        const sizeImages = { ...c.sizeImages };
        if (next.length > 0) sizeImages[size] = next;
        else delete sizeImages[size];
        return { ...c, sizeImages };
      })
    );
  };

  const clearSizeImages = (colorIndex: number, size: string) => {
    setColors((prev) =>
      prev.map((c, i) => {
        if (i !== colorIndex) return c;
        const sizeImages = { ...c.sizeImages };
        delete sizeImages[size];
        return { ...c, sizeImages };
      })
    );
  };

  const setSizeDraft = (colorId: string, value: string) => {
    setSizeDrafts((prev) => ({ ...prev, [colorId]: value }));
  };

  const addSizeToColor = (colorIndex: number) => {
    const color = colors[colorIndex];
    if (!color) return;
    const trimmed = (sizeDrafts[color.id] ?? "").trim();
    if (
      !trimmed ||
      color.sizes.some((s) => s.trim().toLowerCase() === trimmed.toLowerCase())
    ) {
      return;
    }
    setColors((prev) =>
      prev.map((c, i) => {
        if (i !== colorIndex) return c;
        const stockBySize = { ...c.stockBySize };
        if (c.sizes.length === 0) {
          const one = (stockBySize["One Size"] ?? "").trim();
          if (one !== "") stockBySize[trimmed] = one;
          delete stockBySize["One Size"];
        }
        return { ...c, sizes: [...c.sizes, trimmed], stockBySize };
      })
    );
    setSizeDrafts((prev) => ({ ...prev, [color.id]: "" }));
  };

  const removeSizeFromColor = (colorIndex: number, size: string) => {
    setColors((prev) =>
      prev.map((c, i) => {
        if (i !== colorIndex) return c;
        const nextSizes = c.sizes.filter((s) => s !== size);
        const sizeImages = { ...c.sizeImages };
        delete sizeImages[size];
        const stockBySize = { ...c.stockBySize };
        if (nextSizes.length === 0) {
          const total = c.sizes.reduce(
            (sum, s) => sum + parseStockValue(c.stockBySize[s]),
            0
          );
          if (total > 0) stockBySize["One Size"] = String(total);
        }
        return { ...c, sizes: nextSizes, stockBySize, sizeImages };
      })
    );
  };

  const reorderColorSizes = (colorIndex: number, nextSizes: string[]) => {
    setColors((prev) =>
      prev.map((c, i) => (i === colorIndex ? { ...c, sizes: nextSizes } : c))
    );
  };

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!name.trim()) newErrors.name = "Product name is required";
    if (!brand.trim()) newErrors.brand = "Brand is required";
    if (!price.trim()) newErrors.price = "Price is required";
    if (!type) newErrors.type = "Type is required";
    if (!category) newErrors.category = "Category is required";
    setErrors(newErrors);
    if (Object.keys(newErrors).length > 0) {
      setActiveTab("general");
      return false;
    }
    if (duplicateColorNames.size > 0) {
      setActiveTab("colors");
      return false;
    }
    if (hasDuplicateColorSizes) {
      setActiveTab("colors");
      return false;
    }
    return true;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    const categoryLabel = categories.find((c) => c.slug === category)?.label ?? category ?? "";

    const hasAny = colors.some((c) => c.name.trim() || c.hexes.some((h) => h.trim()) || c.images.some((img) => img.trim()));
    const variants = hasAny
      ? colors
      : [
          {
            id: makeColorId(),
            name: "Default",
            hexes: ["#e5e7eb"],
            images: [colors[0]?.images[0] ?? ""],
            sizes: [],
            stockBySize: {},
            sizeImages: {},
          },
        ];

    const parseStock = parseStockValue;

    const colorVariants = variants.map((c, i) => {
      const colorSizes: string[] = [];
      c.sizes.forEach((size) => {
        const trimmed = size.trim();
        if (
          trimmed &&
          !colorSizes.some((s) => s.toLowerCase() === trimmed.toLowerCase())
        ) {
          colorSizes.push(trimmed);
        }
      });
      const hasColorSizes = colorSizes.length > 0;
      const stockBySize: Record<string, number> = {};
      const imagesBySize: Record<string, string[]> = {};
      if (hasColorSizes) {
        colorSizes.forEach((s) => {
          stockBySize[s] = parseStock(c.stockBySize[s]);
          const variantImages = (c.sizeImages[s] ?? [])
            .map((img) => img.trim())
            .filter(Boolean);
          if (variantImages.length > 0) imagesBySize[s] = variantImages;
        });
      }
      const normalizedHexes = c.hexes
        .map((h) => normalizeHex(h))
        .filter((h, idx, arr) => arr.findIndex((x) => x === h) === idx);
      const hex = normalizedHexes[0] ?? "#e5e7eb";
      return {
        name: c.name.trim() || (i === 0 ? "Default" : `Color ${i + 1}`),
        hex,
        ...(normalizedHexes.length > 1 ? { hexes: normalizedHexes } : {}),
        images: c.images.map((img) => img.trim()).filter(Boolean),
        sizes: colorSizes,
        stockBySize: hasColorSizes
          ? stockBySize
          : { "One Size": parseStock(c.stockBySize["One Size"]) },
        ...(Object.keys(imagesBySize).length > 0 ? { imagesBySize } : {}),
      };
    });

    const productSizes = Array.from(
      new Set(colorVariants.flatMap((c) => c.sizes))
    );

    const validSections = sections
      .filter((s) => s.title.trim())
      .map((s) => ({ title: s.title.trim(), body: isEmptyHtml(s.body) ? "" : s.body }));

    const input = {
      name: name.trim(),
      brand: brand.trim() || undefined,
      itemCode: itemCode.trim(),
      type,
      category,
      categoryLabel,
      price,
      compareAtPrice: isEditing ? (compareAtPrice.trim() || null) : (compareAtPrice.trim() || undefined),
      sections: validSections,
      sectionsOpen,
      colors: colorVariants,
      sizes: productSizes,
      status,
    };

    setSaving(true);
    const save = isEditing && productId
      ? updateProduct(productId, input)
      : addProduct(input).then(() => undefined);
    save
      .then(() => {
        showToast(isEditing ? "Product updated." : "Product created.");
        navigate("/cms-admin/products");
      })
      .catch((err) =>
        showToast(
          apiErrorMessage(err, "Couldn't save the product. Please try again."),
          false,
          "error"
        )
      )
      .finally(() => setSaving(false));
  };

  const tabs = [
    { key: "general", label: "General" },
    { key: "colors", label: "Colors & Variants", count: colors.length },
    { key: "stock", label: "Stock & Variants", count: colors.reduce((sum, c) => sum + c.sizes.length, 0) || undefined },
    { key: "status", label: "Status" },
  ];

  if (productId && !editing) {
    return null;
  }

  return (
    <div className="flex flex-col gap-y-3 pb-24 md:pb-0">
      <Header
        title={isEditing ? "Edit Product" : "Add Product"}
        subtitle={isEditing ? editing?.id : "Create a new product"}
        actions={
          <>
            <Link to="/cms-admin/products"><Button variant="secondary" size="header">Cancel</Button></Link>
            <Button variant="primary" size="header" form="product-form" type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </>
        }
      />

      <form id="product-form" onSubmit={handleSubmit} className="flex flex-col gap-y-3">
        <Container>
          <div className="px-4 pt-2 sm:px-6">
            <Tabs items={tabs} active={activeTab} onChange={setActiveTab} />
          </div>

          {activeTab === "general" && (
            <div className="grid grid-cols-1 gap-4 px-4 py-4 sm:px-6 lg:grid-cols-2">
              <div className="flex flex-col gap-2 lg:col-span-2">
                <Label htmlFor="name">Name *</Label>
                <Input id="name" value={name} onChange={(e) => { setName(e.target.value); if (errors.name) setErrors((p) => { const n = { ...p }; delete n.name; return n; }); }} placeholder="e.g. Noane Side-Pocket Bucket Bag" />
                {errors.name && <p className="text-xs text-[var(--tag-red-text)]">{errors.name}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="brand">Brand *</Label>
                <Input id="brand" value={brand} onChange={(e) => { setBrand(e.target.value.toUpperCase()); if (errors.brand) setErrors((p) => { const n = { ...p }; delete n.brand; return n; }); }} placeholder="BRAND X" />
                {errors.brand && <p className="text-xs text-[var(--tag-red-text)]">{errors.brand}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="type">Type *</Label>
                <Select id="type" value={type} onChange={(e) => { setType(e.target.value); setCategory(""); if (errors.type) setErrors((p) => { const n = { ...p }; delete n.type; return n; }); }}>
                  {(types.length > 0 ? types : []).map((t) => (<option key={t.slug} value={t.slug}>{t.label}</option>))}
                </Select>
                {errors.type && <p className="text-xs text-[var(--tag-red-text)]">{errors.type}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="category">Category *</Label>
                <Select id="category" value={category} onChange={(e) => { setCategory(e.target.value); if (errors.category) setErrors((p) => { const n = { ...p }; delete n.category; return n; }); }}>
                  <option value="">Select a category</option>
                  {categories.map((c) => (<option key={c.slug} value={c.slug}>{c.label}</option>))}
                </Select>
                {errors.category && <p className="text-xs text-[var(--tag-red-text)]">{errors.category}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="price">Price *</Label>
                <Input id="price" value={price} onChange={(e) => { setPrice(e.target.value); if (errors.price) setErrors((p) => { const n = { ...p }; delete n.price; return n; }); }} placeholder="P79.00" />
                {errors.price && <p className="text-xs text-[var(--tag-red-text)]">{errors.price}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="compareAtPrice">Compare-at Price</Label>
                <Input id="compareAtPrice" value={compareAtPrice} onChange={(e) => setCompareAtPrice(e.target.value)} placeholder="Optional" />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="itemCode">Item Code</Label>
                <Input
                  id="itemCode"
                  value={itemCode}
                  maxLength={200}
                  onChange={(e) => setItemCode(e.target.value)}
                  placeholder="e.g. oc#213889798123"
                />
              </div>
              <div className="flex flex-col gap-2 lg:col-span-2">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <Label>Content Sections</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Switch checked={sectionsOpen} onCheckedChange={setSectionsOpen} />
                    <span className="text-xs text-[var(--fg-muted)]">Open by default</span>
                    <Button
                      variant="secondary"
                      size="small"
                      type="button"
                      onClick={() => setSections((prev) => [...prev, { id: `sec-${Date.now()}-${prev.length}`, title: "", body: "" }])}
                    >
                      <Plus className="h-4 w-4" /> Add Section
                    </Button>
                  </div>
                </div>
                <p className="text-xs text-[var(--fg-muted)]">
                  Select text and use the toolbar to make it bold or italic, add lists, or insert a table.
                </p>
                <div className="flex flex-col gap-3">
                  <SortableList
                    items={sections}
                    onReorder={setSections}
                    keyExtractor={(s, idx) => s.id ?? `sec-fallback-${idx}`}
                    renderItem={(s, idx, dragHandleProps) => (
                      <div className="flex flex-col gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
                        <div className="flex items-center gap-2">
                          <DragHandle handleProps={dragHandleProps} />
                          <Input
                            value={s.title}
                            onChange={(e) =>
                              setSections((prev) => prev.map((sec, i) => (i === idx ? { ...sec, title: e.target.value } : sec)))
                            }
                            placeholder={`Section title${idx >= 2 ? " (e.g. Materials, Sizing Guide)" : ""}`}
                            className="flex-1"
                          />
                          {sections.length > 1 && (
                            <Button variant="ghost" size="small" type="button" onClick={() => setSections((prev) => prev.filter((_, i) => i !== idx))} aria-label="Remove section">
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                        <RichTextEditor
                          value={s.body}
                          onChange={(html) =>
                            setSections((prev) => prev.map((sec, i) => (i === idx ? { ...sec, body: html } : sec)))
                          }
                          ariaLabel={`Content for section ${idx + 1}`}
                          className="rte-product"
                        />
                      </div>
                    )}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === "colors" && (
            <div className="flex flex-col gap-3 px-4 py-4 sm:px-6">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-[var(--fg-base)]">
                    Colours &amp; Variants
                  </p>
                  <p className="text-xs text-[var(--fg-muted)]">
                    Add colours, sizes per colour, and upload images. Colours with images
                    use the first image as the main storefront thumbnail.
                  </p>
                </div>
                <Button variant="secondary" size="small" type="button" onClick={addColor}>
                  <Plus className="h-4 w-4" /> Add Colour
                </Button>
              </div>

              <DndContainer
                onDragEnd={(_activeId, _overId, activeData, overData) => {
                  if (activeData?.kind !== "color" || overData?.kind !== "color") return;
                  const oldIndex = Number(activeData.colorIndex);
                  const newIndex = Number(overData.colorIndex);
                  if (Number.isNaN(oldIndex) || Number.isNaN(newIndex)) return;
                  setColors((prev) => arrayMove(prev, oldIndex, newIndex));
                }}
              >
                <SortableItems
                  items={colors}
                  keyExtractor={(c) => c.id}
                  getItemData={(_c, colorIndex) => ({ kind: "color", colorIndex })}
                  renderItem={(c, index, dragHandleProps) => {
                    const sizeDraft = sizeDrafts[c.id] ?? "";
                    const trimmedDraft = sizeDraft.trim();
                    const draftExists =
                      trimmedDraft !== "" &&
                      c.sizes.some(
                        (s) => s.trim().toLowerCase() === trimmedDraft.toLowerCase()
                      );
                    const duplicateColorSizeKeys = duplicateKeys(c.sizes);
                    const colorName = c.name.trim() || `Colour ${index + 1}`;
                    const totalStock = c.sizes.reduce(
                      (sum, s) => sum + parseStockValue(c.stockBySize[s]),
                      0
                    );
                    return (
                    <div key={c.id} className="flex flex-col gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 sm:p-5 shadow-sm">
                      {/* Header */}
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <DragHandle handleProps={dragHandleProps} />
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide">
                              {index === 0 ? "Primary colour" : `Colour ${index + 1}`}
                            </span>
                            <span
                              className="h-9 w-9 shrink-0 rounded-full border border-[var(--border-base)]"
                              style={{ background: colorSwatchCss(c.hexes.map(normalizeHex)) }}
                            />
                          </div>
                          <div>
                            <Label htmlFor={`color-name-${index}`}>Name</Label>
                            <Input
                              id={`color-name-${index}`}
                              value={c.name}
                              onChange={(e) => setColor(index, { name: e.target.value })}
                              placeholder="e.g. Black"
                              className="max-w-sm sm:max-w-xs"
                            />
                            {duplicateColorNames.has(colorNameKeys[index]) && (
                              <p className="mt-1 text-xs text-[var(--tag-red-text)]">
                                Colour names must be unique within this product.
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-end gap-2">
                          <span className="text-xs text-[var(--fg-muted)]">
                            {totalStock <= 0 ? "Out of stock" : `${totalStock} in stock`}
                          </span>
                          {colors.length > 1 && (
                            <Button
                              variant="ghost"
                              size="small"
                              type="button"
                              onClick={() => removeColor(index)}
                              aria-label="Remove colour"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
                        {/* Hex / swatches */}
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor={`color-hex-${index}`}>Colour swatch(es)</Label>
                            {c.hexes.length < 3 && (
                              <Button variant="ghost" size="small" type="button" onClick={() => addColorToVariant(index)} className="h-6">
                                <Plus className="h-3 w-3" /> Add swatch
                              </Button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-start gap-1.5">
                            <span className="mt-1 h-8 w-8 shrink-0 rounded-full border border-[var(--border-base)]" style={{ background: colorSwatchCss(c.hexes.map(normalizeHex)) }} />
                            {c.hexes.map((hex, hexIndex) => (
                              <div key={`${index}-${hexIndex}`} className="flex items-center gap-1.5">
                                <input
                                  type="color"
                                  value={normalizeHex(hex)}
                                  onChange={(e) => setVariantColor(index, hexIndex, e.target.value)}
                                  className="h-7 w-9 shrink-0 cursor-pointer rounded-md border border-[var(--border-base)] bg-transparent p-0.5"
                                  aria-label={`Swatch ${hexIndex + 1}`}
                                />
                                <Input
                                  id={hexIndex === 0 ? `color-hex-${index}` : undefined}
                                  value={hex}
                                  onChange={(e) => setVariantColor(index, hexIndex, e.target.value)}
                                  placeholder="#e5e7eb"
                                  className="w-full min-w-0 sm:w-32"
                                />
                                {c.hexes.length > 1 && (
                                  <Button variant="ghost" size="small" type="button" onClick={() => removeColorFromVariant(index, hexIndex)} aria-label={`Remove swatch ${hexIndex + 1}`} className="h-7 w-7 p-0">
                                    <X className="h-3 w-3" />
                                  </Button>
                                )}
                              </div>
                            ))}
                          </div>
                          <p className="text-xs text-[var(--fg-muted)]">
                            Up to 3 swatches are blended for the storefront colour circle
                            (e.g. Yellow/Gold).
                          </p>
                        </div>

                        {/* Sizes */}
                        <div className="flex flex-col gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <Label>Sizes for {colorName}</Label>
                            <span className="text-xs text-[var(--fg-muted)]">
                              {c.sizes.length === 0
                                ? "No size selector"
                                : `${c.sizes.length} size${c.sizes.length === 1 ? "" : "s"}`}
                            </span>
                          </div>
                          {c.sizes.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <SortableList
                                items={c.sizes}
                                onReorder={(next) => reorderColorSizes(index, next)}
                                keyExtractor={(s) => s}
                                layout="horizontal"
                                renderItem={(s, _sizeIndex, sizeDragHandleProps) => (
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-full border bg-[var(--bg-subtle)] py-1 pl-1 pr-1.5 text-sm font-medium text-[var(--fg-base)] ${
                                      duplicateColorSizeKeys.has(s.trim().toLowerCase())
                                        ? "border-[var(--tag-red-text)]"
                                        : "border-[var(--border-subtle)]"
                                    }`}
                                  >
                                    <span
                                      className="cursor-grab touch-none text-[var(--fg-muted)] hover:text-[var(--fg-base)]"
                                      {...sizeDragHandleProps}
                                    >
                                      <GripVertical className="h-3 w-3" />
                                    </span>
                                    {s}
                                    <button
                                      type="button"
                                      onClick={() => removeSizeFromColor(index, s)}
                                      aria-label={`Remove size ${s}`}
                                      className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </span>
                                )}
                              />
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--fg-muted)]">
                              Leave empty if this colour is sold without choosing a size.
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <Input
                              value={sizeDraft}
                              onChange={(e) => setSizeDraft(c.id, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  addSizeToColor(index);
                                }
                              }}
                              placeholder="Add a size — e.g. S, M, 38, One Size"
                              className="min-w-0 flex-1 sm:w-64 sm:flex-none"
                              aria-label={`Add size for ${colorName}`}
                            />
                            <Button
                              variant="secondary"
                              size="small"
                              type="button"
                              onClick={() => addSizeToColor(index)}
                              disabled={!trimmedDraft || draftExists}
                            >
                              <Plus className="h-4 w-4" /> Add size
                            </Button>
                          </div>
                          {duplicateColorSizeKeys.size > 0 && (
                            <p className="mt-1 text-xs text-[var(--tag-red-text)]">
                              Sizes must be unique within this colour.
                            </p>
                          )}
                        </div>

                        {/* Colour images */}
                        <div className="flex flex-col gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <Label>Colour images</Label>
                            <div className="flex items-center gap-1">
                              <UploadButton
                                label="Upload"
                                multiple
                                onUploaded={(url) => {
                                  setColors((prev) =>
                                    prev.map((c, i) =>
                                      i === index && !c.images.includes(url)
                                        ? { ...c, images: [...c.images.filter((img) => img.trim()), url] }
                                        : c
                                    )
                                  );
                                }}
                              />
                            </div>
                          </div>
                          {index === 0 && (
                            <p className="mt-1 text-xs text-[var(--fg-muted)]">
                              The first image of the primary colour is the main product image.
                              Drag to reorder.
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {c.images.some((img) => img.trim()) ? (
                              <>
                                {c.images.map((img, imgIdx) => (
                                  <div key={`${index}-${imgIdx}`} className="relative flex-shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setPreviewImage(img)}
                                      title="Click to preview"
                                      aria-label={`Preview ${colorName} image ${imgIdx + 1}`}
                                      className="block cursor-zoom-in overflow-hidden rounded-md outline-none transition-shadow hover:ring-2 hover:ring-[var(--border-base)] focus-visible:ring-2 focus-visible:ring-[var(--fg-base)]"
                                    >
                                      <img
                                        src={img}
                                        alt=""
                                        className="h-20 w-20 rounded-md object-cover bg-[var(--bg-base)] transition-transform duration-200 hover:scale-105"
                                      />
                                    </button>
                                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[9px] font-medium uppercase tracking-wide text-white">
                                      {imgIdx === 0 ? "Main" : `Img ${imgIdx + 1}`}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => removeImageFromColor(index, imgIdx)}
                                      aria-label="Remove image"
                                      className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-base)] bg-[var(--bg-base)] text-[var(--fg-muted)] shadow-sm transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </div>
                                ))}
                                <div className="relative flex-shrink-0">
                                  <button
                                    type="button"
                                    className="h-20 w-20 rounded-md border-2 border-dashed border-[var(--border-base)] bg-[var(--bg-field)] text-[var(--fg-muted)] flex items-center justify-center transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                                    aria-label="Add more colour images"
                                  >
                                    <Plus className="h-4 w-4" />
                                  </button>
                                </div>
                              </>
                            ) : (
                              <div className="flex flex-col items-center justify-center gap-2 h-20 rounded-md border-2 border-dashed border-[var(--border-base)] bg-[var(--bg-field)] text-[var(--fg-muted)]">
                                <Upload className="h-5 w-5" />
                                <p className="text-xs">No images yet</p>
                                <p className="text-[10px] text-[var(--fg-disabled)]">Upload to add colour images</p>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Size images */}
                        {c.sizes.length > 0 && (
                          <div className="flex flex-col gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] p-3 lg:col-span-2">
                            <div className="flex items-center justify-between gap-2">
                              <Label>Size images (optional)</Label>
                              <span className="text-xs text-[var(--fg-muted)]">
                                Override colour images for specific sizes
                              </span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {c.sizes.map((sz) => {
                                const imgs = c.sizeImages[sz] ?? [];
                                return (
                                  <div key={sz} className="flex flex-col gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
                                    <div className="flex items-center justify-between gap-1.5">
                                      <span className="text-xs font-medium uppercase tracking-wide text-[var(--fg-base)]">{sz}</span>
                                      <Button
                                        variant="ghost"
                                        size="small"
                                        type="button"
                                        disabled={imgs.length === 0}
                                        onClick={() => clearSizeImages(index, sz)}
                                      >
                                        Use colour images
                                      </Button>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <UploadButton
                                        label={imgs.length > 0 ? "Add" : "Upload"}
                                        multiple
                                        onUploaded={(url) => addSizeImage(index, sz, url)}
                                      />
                                    </div>
                                    {imgs.length > 0 ? (
                                      <div className="mt-1 flex flex-wrap gap-1.5">
                                        {imgs.map((img, imgIdx) => (
                                          <div key={`${sz}-${imgIdx}`} className="relative flex-shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => setPreviewImage(img)}
                                              title="Click to preview"
                                              aria-label={`Preview ${colorName} ${sz} image ${imgIdx + 1}`}
                                              className="block cursor-zoom-in overflow-hidden rounded-md outline-none transition-shadow hover:ring-2 hover:ring-[var(--border-base)] focus-visible:ring-2 focus-visible:ring-[var(--fg-base)]"
                                            >
                                              <img
                                                src={img}
                                                alt=""
                                                className="h-16 w-16 rounded-md object-cover bg-[var(--bg-base)]"
                                              />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => removeSizeImage(index, sz, imgIdx)}
                                              aria-label={`Remove ${sz} image ${imgIdx + 1}`}
                                              className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border border-[var(--border-base)] bg-[var(--bg-base)] text-[var(--fg-muted)] shadow-sm transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                                            >
                                              <X className="h-3 w-3" />
                                            </button>
                                            {imgIdx === 0 && (
                                              <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[9px] font-medium uppercase tracking-wide text-white">
                                                Main
                                              </span>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    ) : (
                                      <p className="mt-1 text-xs text-[var(--fg-muted)]">Using colour images.</p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                            <p className="mt-1 text-xs text-[var(--fg-muted)]">
                              Only upload images for sizes that look different. Every other size
                              inherits the colour images above.
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                    );
                  }}
                />
              </DndContainer>
              <div className="flex justify-end">
                <Button variant="secondary" size="small" type="button" onClick={addColor}>
                  <Plus className="h-4 w-4" /> Add Colour
                </Button>
              </div>
            </div>
          )}

          {activeTab === "stock" && (
            <div className="flex flex-col gap-4 px-4 py-4 sm:px-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[var(--fg-base)]">Inventory</p>
                  <p className="mt-0.5 text-xs text-[var(--fg-muted)]">
                    {isEditing
                      ? "Existing stock is read-only here. Use Adjust Stock so every change is recorded in Inventory with a reason."
                      : "Enter initial stock for each colour and size. Saved as Initial stock."}
                  </p>
                </div>
                {isEditing && (
                  <Button
                    variant="secondary"
                    size="small"
                    type="button"
                    onClick={() => setStockModalOpen(true)}
                  >
                    <SwatchBook className="h-4 w-4" />
                    Adjust Stock
                  </Button>
                )}
              </div>

              {stockGroups.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 rounded-lg border-2 border-dashed border-[var(--border-base)] bg-[var(--bg-field)]">
                  <Package className="h-8 w-8 text-[var(--fg-muted)]" />
                  <p className="mt-2 text-sm text-[var(--fg-muted)]">
                    No variants yet. Add a colour and size in{" "}
                    <span className="font-medium text-[var(--fg-base)]">
                      Colours &amp; Variants
                    </span>
                    first.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {stockGroups.map((group) => {
                    const total = group.rows.reduce(
                      (sum, row) => sum + parseStockValue(row.value),
                      0
                    );
                    const hasAnyEditable = group.rows.some((r) => r.editable);
                    return (
                      <div
                        key={`${group.name}-${group.colorIndex}`}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-base)] p-4 sm:p-5 shadow-sm"
                      >
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <span
                              className="h-8 w-8 shrink-0 rounded-full border border-[var(--border-base)]"
                              style={{ background: colorSwatchCss(group.hexes) }}
                            />
                            <div>
                              <p className="text-sm font-medium text-[var(--fg-base)]">
                                {group.name}
                              </p>
                              <p className="text-xs text-[var(--fg-muted)]">
                                {total <= 0
                                  ? "Out of stock"
                                  : `${total} unit${total === 1 ? "" : "s"} in stock`}
                              </p>
                            </div>
                          </div>
                          {!hasAnyEditable && (
                            <span className="text-xs text-[var(--tag-red-text)] font-medium">
                              Read-only
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 sm:grid-cols-[minmax(0,1fr)_12rem]">
                          {group.rows.map((row) => (
                            <div key={`${group.name}-${row.size}`} className="contents">
                              <p className="truncate text-sm text-[var(--fg-base)]">
                                {row.size}
                              </p>
                              <Input
                                type="number"
                                min={0}
                                max={MAX_STOCK}
                                aria-label={`${group.name} ${row.size} stock`}
                                value={row.value}
                                disabled={!row.editable}
                                onChange={(e) => {
                                  setStockBySize(group.colorIndex, row.size, e.target.value);
                                }}
                                placeholder="0"
                                className={
                                  !row.editable
                                    ? "bg-[var(--bg-disabled)] text-[var(--fg-disabled)]"
                                    : ""
                                }
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {isEditing && (
                <p className="mt-1 text-xs text-[var(--fg-muted)]">
                  Initial stock entered for newly added colours or sizes is saved with the
                  product and recorded as Initial stock.
                </p>
              )}
            </div>
          )}

          {activeTab === "status" && (
            <div className="flex flex-col gap-4 px-4 py-4 sm:px-6">
              <div className="flex flex-col gap-2">
                <Label>Product Status</Label>
                <div className="flex flex-wrap gap-2">
                  {(["draft", "active"] as ProductStatus[]).map((s) => (
                    <button key={s} type="button" onClick={() => setStatus(s)}
                      className={`rounded-md border px-4 py-2 text-[13px] font-medium transition-colors ${status === s ? "border-[var(--bg-interactive)] bg-[var(--bg-interactive)] text-[var(--fg-on-color)]" : "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--fg-base)] hover:bg-[var(--bg-subtle-hover)]"}`}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--fg-muted)]">
                  {status === "draft" && "Draft products are hidden from the storefront."}
                  {status === "active" && "Active products are visible on the storefront."}
                </p>
                <p className="text-xs text-[var(--fg-muted)]">
                  A product shows as "Sold Out" automatically when every colour has 0 stock.
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <Label>New Arrival</Label>
                <p className="text-xs text-[var(--fg-muted)]">
                  Automatic: products are shown as "New" for{" "}
                  {settings.newArrivalDays} day{settings.newArrivalDays === 1 ? "" : "s"} after
                  they are added. Change this in Settings.
                </p>
              </div>
            </div>
          )}
        </Container>
      </form>

      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t border-[var(--border-base)] bg-[var(--bg-base)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[var(--elevation-flyout)] md:hidden">
        <Link to="/cms-admin/products" className="flex-1">
          <Button variant="secondary" size="base" className="w-full">
            Cancel
          </Button>
        </Link>
        <Button
          variant="primary"
          size="base"
          form="product-form"
          type="submit"
          disabled={saving}
          className="flex-1"
        >
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>

      <StockAdjustModal
        product={stockProduct}
        open={stockModalOpen}
        onClose={() => setStockModalOpen(false)}
        onSaved={handleStockSaved}
      />

      {previewImage &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Image preview"
            className="fixed inset-0 z-[100] flex cursor-zoom-out items-center justify-center bg-black/90 p-4 sm:p-8"
            onClick={() => setPreviewImage(null)}
          >
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close image preview"
              className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-black/50 text-white/80 transition-colors hover:bg-black/70 hover:text-white"
            >
              <X className="h-6 w-6" />
            </button>
            <img
              src={previewImage}
              alt=""
              className="max-h-full max-w-full rounded-md object-contain shadow-2xl"
            />
          </div>,
          document.body
        )}
    </div>
  );
}
