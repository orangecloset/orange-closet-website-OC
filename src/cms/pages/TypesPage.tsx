import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { useToast } from "../store/toastContext";
import { useCms } from "../store/cmsContext";
import { api } from "../lib/api";
import { invalidateProducts, useCategoryProductCounts } from "../lib/queries";
import { UNCATEGORIZED_CATEGORY, type ProductTypeInfo, type TypeCategory } from "../../data/store-types";
import { ActionMenu, Button, Container, Header, Input, Label, Modal, MobileList, Select } from "../components/ui";
import { DndContainer, SortableItems, DragHandle } from "../components/SortableList";
import { arrayMove } from "@dnd-kit/sortable";
import { TypeFormModal } from "../components/TypeFormModal";
import { slugify, emptyForm, toForm, type FormState } from "../lib/formHelpers";
import { SubCategoryFormModal } from "../components/SubCategoryFormModal";
import { emptySubCategory, type SubCategoryForm } from "../lib/formHelpers";

const RESERVED_TYPE_PATHS = new Set(["shopping-bag"]);

export default function TypesPage() {
  const { types, addType, updateType, reorderTypes, deleteType, flushSaves } = useCms();
  const { showToast } = useToast();
  const {
    data: productCounts,
    isPending: countsPending,
    isError: countsError,
  } = useCategoryProductCounts();
  const typeProductCount = (slug: string): string | number => {
    if (countsPending) return "…";
    if (countsError) return "—";
    return productCounts?.byType[slug] ?? 0;
  };
  const subCategoryCounts = (typeSlug: string): Record<string, number> | null => {
    if (countsPending || countsError) return null;
    return productCounts?.bySubcategory[typeSlug] ?? {};
  };
  const [deleteProductCount, setDeleteProductCount] = useState(0);
  const [deleteCountLoading, setDeleteCountLoading] = useState(false);
  const [deleteCountError, setDeleteCountError] = useState(false);
  const [deleteDestinationType, setDeleteDestinationType] = useState("");
  const [deleteDestinationCategory, setDeleteDestinationCategory] = useState<string>(UNCATEGORIZED_CATEGORY.slug);
  const [deleteKeyword, setDeleteKeyword] = useState("");
  const [deletingType, setDeletingType] = useState(false);
  const [editing, setEditing] = useState<ProductTypeInfo | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [savingType, setSavingType] = useState(false);
  const [savingSub, setSavingSub] = useState(false);
  const [uploadingType, setUploadingType] = useState(false);
  const [uploadingSub, setUploadingSub] = useState(false);

  const [subCategoryTarget, setSubCategoryTarget] = useState<ProductTypeInfo | null>(null);
  const [subForm, setSubForm] = useState<SubCategoryForm>(emptySubCategory);
  const [editingSubIndex, setEditingSubIndex] = useState<number | null>(null);
  const [subDeleteIndex, setSubDeleteIndex] = useState<number | null>(null);
  const [subDeleteProductCount, setSubDeleteProductCount] = useState(0);
  const [subDeleteCountLoading, setSubDeleteCountLoading] = useState(false);
  const [subDeleteCountError, setSubDeleteCountError] = useState(false);
  const [subDeleteDestination, setSubDeleteDestination] = useState<string>(UNCATEGORIZED_CATEGORY.slug);
  const [subDeleteKeyword, setSubDeleteKeyword] = useState("");
  const [deletingSubCategory, setDeletingSubCategory] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setCreating(true);
  };

  const openEdit = (t: ProductTypeInfo) => {
    setEditing(t);
    setForm(toForm(t));
    setCreating(true);
  };

  const openAddSubCategory = (t: ProductTypeInfo) => {
    setSubCategoryTarget(t);
    setEditingSubIndex(null);
    setSubForm(emptySubCategory);
  };

  const openEditSubCategory = (index: number) => {
    if (!subCategoryTarget) return;
    const c = subCategoryTarget.categories[index];
    if (!c) return;
    setEditingSubIndex(index);
    setSubForm({ label: c.label, slug: c.slug, tagline: c.tagline ?? "", heroImage: c.heroImage ?? "" });
  };

  const closeSubCategoryModal = () => {
    setSubCategoryTarget(null);
    setEditingSubIndex(null);
    setSubForm(emptySubCategory);
    setSubDeleteIndex(null);
  };

  const handleSubCategorySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!subCategoryTarget) return;
    const label = subForm.label.trim();
    const slug = subForm.slug.trim() || slugify(subForm.label);
    if (!label && !slug) return;

    const categories = [...subCategoryTarget.categories];
    const entry: TypeCategory = { label: label || slug, slug, tagline: subForm.tagline.trim() || undefined, heroImage: subForm.heroImage.trim() || undefined };
    if (editingSubIndex !== null && categories[editingSubIndex]) {
      categories[editingSubIndex] = entry;
    } else {
      categories.push(entry);
    }
    setSavingSub(true);
    try {
      if (editingSubIndex !== null) {
        const oldSlug = subCategoryTarget.categories[editingSubIndex]?.slug;
        if (oldSlug) {
          await api.renameSubCategory(subCategoryTarget.slug, oldSlug, slug, entry.label);
          invalidateProducts();
        }
      }
      updateType(subCategoryTarget.slug, { categories });
      await flushSaves();
      showToast(editingSubIndex !== null ? "Sub-category updated." : "Sub-category added.");
      closeSubCategoryModal();
    } catch {
      showToast("Couldn't save the sub-category. Please try again.");
    } finally {
      setSavingSub(false);
    }
  };

  const removeSubCategory = async (index: number, reassignedCount: number) => {
    if (!subCategoryTarget) return;
    const previous = subCategoryTarget;
    const categories = subCategoryTarget.categories.filter((_, i) => i !== index);
    updateType(subCategoryTarget.slug, { categories });
    setSubCategoryTarget({ ...subCategoryTarget, categories });
    try {
      await flushSaves();
      showToast(
        reassignedCount > 0
          ? `${reassignedCount} product(s) reassigned. Sub-category deleted.`
          : "Sub-category deleted."
      );
      setSubDeleteIndex(null);
    } catch {
      updateType(previous.slug, { categories: previous.categories });
      setSubCategoryTarget(previous);
      setSubDeleteIndex(null);
      showToast("Products were reassigned, but the sub-category couldn't be saved. It was restored; please try again.", false, "error");
    }
  };

  const setField = (patch: Partial<FormState>) => setForm((prev) => ({ ...prev, ...patch }));

  const effectiveTypeSlug = (form.slug.trim() || slugify(form.label)).toLowerCase();
  const normalizedTypeRoute = (form.route.trim() || `/${effectiveTypeSlug}`)
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
  const typeSlugReserved =
    RESERVED_TYPE_PATHS.has(effectiveTypeSlug) ||
    RESERVED_TYPE_PATHS.has(normalizedTypeRoute);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (typeSlugTaken || typeSlugReserved) return;
    const slug = form.slug.trim() || slugify(form.label);
    let route = form.route.trim() || `/${slug}`;
    if (
      editing &&
      editing.slug !== slug &&
      route.replace(/^\/+|\/+$/g, "").toLowerCase() === editing.slug.toLowerCase()
    ) {
      route = `/${slug}`;
    }
    const payload = {
      slug,
      label: form.label.trim() || slug,
      route,
      tagline: form.tagline.trim(),
      heroImage: form.heroImage.trim(),
      categories: editing?.categories ?? [],
    };

    setSavingType(true);
    try {
      if (editing) {
        if (editing.slug !== slug) {
          await api.renameCategory(editing.slug, slug);
          invalidateProducts();
        }
        updateType(editing.slug, payload);
        await flushSaves();
        showToast("Category updated.");
      } else {
        addType(payload);
        await flushSaves();
        showToast("Category added.");
      }
      setCreating(false);
      setEditing(null);
      setForm(emptyForm);
    } catch {
      showToast("Couldn't save the category. Please try again.");
    } finally {
      setSavingType(false);
    }
  };

  const typeSlugTaken = useMemo(
    () =>
      Boolean(form.slug.trim() &&
      types.some((t) => t.slug === form.slug.trim() && t.slug !== editing?.slug)),
    [form.slug, types, editing]
  );

  useEffect(() => {
    if (!deleteTarget) return;
    let cancelled = false;
    setDeleteCountLoading(true);
    setDeleteCountError(false);
    Promise.all([
      api.listProductsPaged({ page: 1, limit: 1, type: deleteTarget }),
      api.listProductsPaged({ page: 1, limit: 1, type: deleteTarget, status: "deleted" }),
    ])
      .then(([active, deleted]) => {
        if (!cancelled) setDeleteProductCount(active.totalItems + deleted.totalItems);
      })
      .catch(() => {
        if (!cancelled) setDeleteCountError(true);
      })
      .finally(() => {
        if (!cancelled) setDeleteCountLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [deleteTarget]);

  useEffect(() => {
    if (subDeleteIndex === null || !subCategoryTarget) return;
    const category = subCategoryTarget.categories[subDeleteIndex];
    if (!category) return;
    let cancelled = false;
    setSubDeleteCountLoading(true);
    setSubDeleteCountError(false);
    Promise.all([
      api.listProductsPaged({
        page: 1,
        limit: 1,
        type: subCategoryTarget.slug,
        category: category.slug,
      }),
      api.listProductsPaged({
        page: 1,
        limit: 1,
        type: subCategoryTarget.slug,
        category: category.slug,
        status: "deleted",
      }),
    ])
      .then(([active, deleted]) => {
        if (!cancelled) setSubDeleteProductCount(active.totalItems + deleted.totalItems);
      })
      .catch(() => {
        if (!cancelled) setSubDeleteCountError(true);
      })
      .finally(() => {
        if (!cancelled) setSubDeleteCountLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subDeleteIndex, subCategoryTarget]);

  const openDeleteType = (slug: string) => {
    setDeleteTarget(slug);
    setDeleteProductCount(0);
    setDeleteCountError(false);
    setDeleteDestinationType(types.find((type) => type.slug !== slug)?.slug ?? "");
    setDeleteDestinationCategory(UNCATEGORIZED_CATEGORY.slug);
    setDeleteKeyword("");
  };

  const openSubCategoryDelete = (index: number) => {
    setSubDeleteIndex(index);
    setSubDeleteProductCount(0);
    setSubDeleteCountError(false);
    setSubDeleteDestination(UNCATEGORIZED_CATEGORY.slug);
    setSubDeleteKeyword("");
  };

  const deleteCategory = async () => {
    if (!deleteTarget || deletingType) return;
    const source = types.find((type) => type.slug === deleteTarget);
    if (!source || deleteCountLoading || deleteCountError) return;
    if (deleteKeyword !== source.label) return;

    const destination = types.find((type) => type.slug === deleteDestinationType);
    if (deleteProductCount > 0 && !destination) return;
    const destinationCategory =
      deleteDestinationCategory === UNCATEGORIZED_CATEGORY.slug
        ? UNCATEGORIZED_CATEGORY
        : destination?.categories.find((category) => category.slug === deleteDestinationCategory);
    if (deleteProductCount > 0 && (!destination || !destinationCategory)) return;

    setDeletingType(true);
    let reassignmentCompleted = false;
    try {
      let reassignedCount = 0;
      if (deleteProductCount > 0 && destination && destinationCategory) {
        const result = await api.reassignProductsByCategory({
          sourceType: source.slug,
          targetType: destination.slug,
          targetCategory: destinationCategory.slug,
          targetCategoryLabel: destinationCategory.label,
        });
        reassignedCount = result.updatedCount;
        reassignmentCompleted = true;
        invalidateProducts();
      }
      await deleteType(source.slug);
      showToast(
        reassignedCount > 0
          ? `${reassignedCount} product(s) reassigned. Category deleted.`
          : "Category deleted."
      );
      setDeleteTarget(null);
    } catch {
      showToast(
        reassignmentCompleted
          ? "Products were reassigned, but the category couldn't be deleted. Please try again."
          : "Couldn't reassign products or delete the category. Please try again.",
        false,
        "error"
      );
    } finally {
      setDeletingType(false);
    }
  };

  const deleteSubCategory = async () => {
    if (subDeleteIndex === null || !subCategoryTarget || deletingSubCategory) return;
    const source = subCategoryTarget.categories[subDeleteIndex];
    if (!source || subDeleteCountLoading || subDeleteCountError) return;
    if (subDeleteKeyword !== source.label) return;

    const destination =
      subDeleteDestination === UNCATEGORIZED_CATEGORY.slug
        ? UNCATEGORIZED_CATEGORY
        : subCategoryTarget.categories.find(
            (category, index) => index !== subDeleteIndex && category.slug === subDeleteDestination
          );
    if (subDeleteProductCount > 0 && !destination) return;

    setDeletingSubCategory(true);
    try {
      let reassignedCount = 0;
      if (subDeleteProductCount > 0 && destination) {
        const result = await api.reassignProductsByCategory({
          sourceType: subCategoryTarget.slug,
          sourceCategory: source.slug,
          targetType: subCategoryTarget.slug,
          targetCategory: destination.slug,
          targetCategoryLabel: destination.label,
        });
        reassignedCount = result.updatedCount;
        invalidateProducts();
      }
      await removeSubCategory(subDeleteIndex, reassignedCount);
    } catch {
      showToast("Couldn't reassign products. The sub-category was not deleted.", false, "error");
    } finally {
      setDeletingSubCategory(false);
    }
  };

  const destinationType = types.find((type) => type.slug === deleteDestinationType);

  const subSlugConflict = useMemo(() => {
    if (!subCategoryTarget) return false;
    const slug = subForm.slug.trim() || slugify(subForm.label);
    if (!slug) return false;
    return (
      slug === UNCATEGORIZED_CATEGORY.slug ||
      subCategoryTarget.categories.some((c, i) => c.slug === slug && i !== editingSubIndex)
    );
  }, [subCategoryTarget, subForm, editingSubIndex]);

  const handleTypesReorder = async (next: ProductTypeInfo[]) => {
    reorderTypes(next);
    try {
      await flushSaves();
      showToast("Order saved.");
    } catch {
      showToast("Couldn't save the new order. Please try again.");
    }
  };

  const handleSubCategoryReorder = async (categories: TypeCategory[]) => {
    if (!subCategoryTarget) return;
    updateType(subCategoryTarget.slug, { categories });
    setSubCategoryTarget({ ...subCategoryTarget, categories });
    try {
      await flushSaves();
      showToast("Order saved.");
    } catch {
      showToast("Couldn't save the new order. Please try again.");
    }
  };

  const clearSubEdit = () => {
    setEditingSubIndex(null);
    setSubForm(emptySubCategory);
  };

  return (
    <div className="flex flex-col gap-y-3">
      <Header
        title="Categories"
        subtitle="Manage storefront product types."
        actions={
          <Button variant="primary" size="header" className="w-full sm:w-36" onClick={openCreate}>
            <Plus className="h-4 w-4 shrink-0" />
            Add Category
          </Button>
        }
      />

      <Container>
        <div className="hidden overflow-x-auto md:block">
          <div className="w-full min-w-[860px] text-left">
            <div className="flex items-center border-b border-[var(--border-subtle)] text-xs text-[var(--fg-muted)]">
              <div className="w-10 shrink-0 px-3 py-2.5 font-medium"></div>
              <div className="min-w-[220px] flex-1 px-4 py-2.5 font-medium">Category</div>
              <div className="w-48 shrink-0 px-4 py-2.5 font-medium">Route</div>
              <div className="w-32 shrink-0 px-4 py-2.5 font-medium">Sub-categories</div>
              <div className="w-24 shrink-0 px-4 py-2.5 font-medium">Products</div>
              <div className="w-24 shrink-0 px-4 py-2.5 text-right font-medium">Actions</div>
            </div>
            <DndContainer
              onDragEnd={(activeId, overId) => {
                const oldIndex = types.findIndex((t) => t.slug === activeId);
                const newIndex = types.findIndex((t) => t.slug === overId);
                if (oldIndex === -1 || newIndex === -1) return;
                handleTypesReorder(arrayMove(types, oldIndex, newIndex));
              }}
            >
              <SortableItems
                items={types}
                keyExtractor={(t) => t.slug}
                renderItem={(t, _index, dragHandleProps) => (
                  <div className="flex items-center border-b border-[var(--border-subtle)] transition-colors last:border-b-0 hover:bg-[var(--bg-subtle-hover)]">
                    <div className="flex w-10 shrink-0 justify-center px-3 py-3">
                      <DragHandle handleProps={dragHandleProps} />
                    </div>
                    <div className="flex min-w-[220px] flex-1 items-center gap-3 px-4 py-3">
                      <img
                        src={t.heroImage}
                        alt=""
                        className="h-10 w-10 shrink-0 rounded object-cover bg-[var(--bg-subtle)]"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-sm text-[var(--fg-base)]" title={t.label}>{t.label}</p>
                      </div>
                    </div>
                    <div className="flex w-48 shrink-0 items-center px-4 py-3">
                      <span className="truncate text-sm text-[var(--fg-muted)]" title={t.route}>{t.route}</span>
                    </div>
                    <div className="flex w-32 shrink-0 items-center px-4 py-3">
                      <button
                        type="button"
                        onClick={() => openAddSubCategory(t)}
                        className="rounded-md px-2 py-0.5 text-sm tabular-nums text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
                      >
                        {t.categories.length}
                      </button>
                    </div>
                    <div className="flex w-24 shrink-0 items-center px-4 py-3 text-sm tabular-nums text-[var(--fg-muted)]">
                      {typeProductCount(t.slug)}
                    </div>
                    <div className="flex w-24 shrink-0 items-center justify-end px-4 py-3">
                      <ActionMenu
                        items={[
                          {
                            label: "Add sub-category",
                            icon: <Plus className="h-4 w-4" />,
                            onClick: () => openAddSubCategory(t),
                          },
                          {
                            label: "Edit",
                            icon: <Pencil className="h-4 w-4" />,
                            onClick: () => openEdit(t),
                          },
                          {
                            label: "Delete",
                            icon: <Trash2 className="h-4 w-4" />,
                            danger: true,
                            onClick: () => openDeleteType(t.slug),
                          },
                        ]}
                      />
                    </div>
                  </div>
                )}
              />
            </DndContainer>
            {types.length === 0 && (
              <div className="px-6 py-12 text-center text-sm text-[var(--fg-muted)]">
                No categories yet. Click "Add Category" to create one.
              </div>
            )}
          </div>
        </div>

        <MobileList>
          <DndContainer
            onDragEnd={(activeId, overId) => {
              const oldIndex = types.findIndex((t) => t.slug === activeId);
              const newIndex = types.findIndex((t) => t.slug === overId);
              if (oldIndex === -1 || newIndex === -1) return;
              handleTypesReorder(arrayMove(types, oldIndex, newIndex));
            }}
          >
            <SortableItems
              items={types}
              keyExtractor={(t) => t.slug}
              renderItem={(t, _index, dragHandleProps) => (
                <div className="flex items-start gap-2 p-4">
                  <div className="pt-0.5">
                    <DragHandle handleProps={dragHandleProps} />
                  </div>
                  <img
                    src={t.heroImage}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-md object-cover bg-[var(--bg-subtle)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[var(--fg-base)]">{t.label}</p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">{t.route}</p>
                    <p className="truncate text-xs text-[var(--fg-muted)]">
                      <span className="tabular-nums">{typeProductCount(t.slug)}</span>{" "}
                      product{typeProductCount(t.slug) === 1 ? "" : "s"}
                    </p>
                    <button
                      type="button"
                      onClick={() => openAddSubCategory(t)}
                      className="mt-1 rounded text-xs font-medium text-[var(--fg-interactive)]"
                    >
                      {t.categories.length} sub-categor{t.categories.length === 1 ? "y" : "ies"}
                    </button>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <ActionMenu
                      items={[
                        {
                          label: "Add sub-category",
                          icon: <Plus className="h-4 w-4" />,
                          onClick: () => openAddSubCategory(t),
                        },
                        {
                          label: "Edit",
                          icon: <Pencil className="h-4 w-4" />,
                          onClick: () => openEdit(t),
                        },
                        {
                          label: "Delete",
                          icon: <Trash2 className="h-4 w-4" />,
                          danger: true,
                          onClick: () => openDeleteType(t.slug),
                        },
                      ]}
                    />
                  </div>
                </div>
              )}
            />
          </DndContainer>
          {types.length === 0 && (
            <div className="px-4 py-12 text-center text-sm text-[var(--fg-muted)]">
              No categories yet. Click "Add Category" to create one.
            </div>
          )}
        </MobileList>
      </Container>

      <TypeFormModal
        open={creating}
        onClose={() => setCreating(false)}
        editing={editing}
        form={form}
        setField={setField}
        typeSlugTaken={typeSlugTaken}
        typeSlugReserved={typeSlugReserved}
        savingType={savingType}
        uploadingType={uploadingType}
        onUploadBusyChange={setUploadingType}
        onSubmit={handleSubmit}
      />

      <SubCategoryFormModal
        open={subCategoryTarget !== null}
        onClose={closeSubCategoryModal}
        subCategoryTarget={subCategoryTarget}
        editingSubIndex={editingSubIndex}
        subForm={subForm}
        setSubForm={setSubForm}
        subSlugConflict={subSlugConflict}
        savingSub={savingSub}
        uploadingSub={uploadingSub}
        onUploadBusyChange={setUploadingSub}
        onSubmit={handleSubCategorySubmit}
        onEditSubCategory={openEditSubCategory}
        onSetSubDeleteIndex={openSubCategoryDelete}
        onClearEdit={clearSubEdit}
        onReorder={handleSubCategoryReorder}
        subCategoryCounts={
          subCategoryTarget ? subCategoryCounts(subCategoryTarget.slug) : {}
        }
      />

      <Modal
        open={deleteTarget !== null}
        onClose={() => {
          if (!deletingType) setDeleteTarget(null);
        }}
        title="Delete category"
        description={
          deleteTarget
            ? "Products will stay active. Reassign them before removing this category."
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="small"
              onClick={() => setDeleteTarget(null)}
              disabled={deletingType}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="small"
              onClick={() => void deleteCategory()}
              disabled={
                deletingType ||
                deleteCountLoading ||
                deleteCountError ||
                deleteKeyword !== types.find((type) => type.slug === deleteTarget)?.label ||
                (deleteProductCount > 0 &&
                  (!destinationType ||
                    !destinationType.categories.some((category) => category.slug === deleteDestinationCategory) &&
                    deleteDestinationCategory !== UNCATEGORIZED_CATEGORY.slug))
              }
            >
              {deletingType ? "Reassigning…" : "Reassign and delete"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {deleteCountLoading ? (
            <p className="text-sm text-[var(--fg-muted)]">Checking product assignments…</p>
          ) : deleteCountError ? (
            <p className="text-sm text-[var(--tag-red-text)]">
              Couldn’t check the products in this category. Close and reopen this dialog to try again.
            </p>
          ) : deleteProductCount > 0 ? (
            <>
              <p className="text-sm text-[var(--fg-muted)]">
                {deleteProductCount} product(s), including Recently Deleted products, will be reassigned and kept.
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="delete-category-destination">Move products to</Label>
                <Select
                  id="delete-category-destination"
                  value={deleteDestinationType}
                  onChange={(event) => {
                    setDeleteDestinationType(event.target.value);
                    setDeleteDestinationCategory(UNCATEGORIZED_CATEGORY.slug);
                  }}
                >
                  <option value="">Select a category</option>
                  {types
                    .filter((type) => type.slug !== deleteTarget)
                    .map((type) => <option key={type.slug} value={type.slug}>{type.label}</option>)}
                </Select>
              </div>
              {destinationType && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="delete-category-subdestination">Move into sub-category</Label>
                  <Select
                    id="delete-category-subdestination"
                    value={deleteDestinationCategory}
                    onChange={(event) => setDeleteDestinationCategory(event.target.value)}
                  >
                    <option value={UNCATEGORIZED_CATEGORY.slug}>{UNCATEGORIZED_CATEGORY.label}</option>
                    {destinationType.categories
                      .filter((category) => category.slug !== UNCATEGORIZED_CATEGORY.slug)
                      .map((category) => (
                      <option key={category.slug} value={category.slug}>{category.label}</option>
                      ))}
                  </Select>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-[var(--fg-muted)]">No products use this category.</p>
          )}
          {deleteTarget && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="delete-category-keyword">
                Type “{types.find((type) => type.slug === deleteTarget)?.label}” to confirm
              </Label>
              <Input
                id="delete-category-keyword"
                value={deleteKeyword}
                onChange={(event) => setDeleteKeyword(event.target.value)}
                autoComplete="off"
              />
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={subDeleteIndex !== null}
        onClose={() => {
          if (!deletingSubCategory) setSubDeleteIndex(null);
        }}
        title="Delete sub-category"
        description={
          subDeleteIndex !== null && subCategoryTarget
            ? "Products will stay in this category. Reassign them before removing the sub-category."
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="small"
              onClick={() => setSubDeleteIndex(null)}
              disabled={deletingSubCategory}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="small"
              onClick={() => void deleteSubCategory()}
              disabled={
                deletingSubCategory ||
                subDeleteCountLoading ||
                subDeleteCountError ||
                subDeleteIndex === null ||
                subDeleteKeyword !== subCategoryTarget?.categories[subDeleteIndex]?.label ||
                (subDeleteProductCount > 0 &&
                  subDeleteDestination !== UNCATEGORIZED_CATEGORY.slug &&
                  !subCategoryTarget?.categories.some(
                    (category, index) =>
                      index !== subDeleteIndex && category.slug === subDeleteDestination
                  ))
              }
            >
              {deletingSubCategory ? "Reassigning…" : "Reassign and delete"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {subDeleteCountLoading ? (
            <p className="text-sm text-[var(--fg-muted)]">Checking product assignments…</p>
          ) : subDeleteCountError ? (
            <p className="text-sm text-[var(--tag-red-text)]">
              Couldn’t check the products in this sub-category. Close and reopen this dialog to try again.
            </p>
          ) : subDeleteProductCount > 0 ? (
            <>
              <p className="text-sm text-[var(--fg-muted)]">
                {subDeleteProductCount} product(s), including Recently Deleted products, will be reassigned and kept.
              </p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="delete-subcategory-destination">Move products to</Label>
                <Select
                  id="delete-subcategory-destination"
                  value={subDeleteDestination}
                  onChange={(event) => setSubDeleteDestination(event.target.value)}
                >
                  <option value={UNCATEGORIZED_CATEGORY.slug}>{UNCATEGORIZED_CATEGORY.label}</option>
                  {subCategoryTarget?.categories.map((category, index) =>
                    index !== subDeleteIndex && category.slug !== UNCATEGORIZED_CATEGORY.slug
                      ? <option key={category.slug} value={category.slug}>{category.label}</option>
                      : null
                  )}
                </Select>
              </div>
            </>
          ) : (
            <p className="text-sm text-[var(--fg-muted)]">No products use this sub-category.</p>
          )}
          {subDeleteIndex !== null && subCategoryTarget && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="delete-subcategory-keyword">
                Type “{subCategoryTarget.categories[subDeleteIndex]?.label}” to confirm
              </Label>
              <Input
                id="delete-subcategory-keyword"
                value={subDeleteKeyword}
                onChange={(event) => setSubDeleteKeyword(event.target.value)}
                autoComplete="off"
              />
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
