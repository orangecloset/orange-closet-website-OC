import { useEffect, useRef, type FormEvent } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import type { ProductTypeInfo, TypeCategory } from "../../data/store-types";
import { cn } from "../lib/utils";
import { ActionMenu, Button, Input, Label, Modal } from "./ui";
import { UploadButton } from "./UploadButton";
import { SortableList, DragHandle } from "./SortableList";
import { slugify, type SubCategoryForm } from "../lib/formHelpers";

function SubCategoryFormModal({
  open,
  onClose,
  subCategoryTarget,
  editingSubIndex,
  subForm,
  setSubForm,
  subSlugConflict,
  savingSub,
  uploadingSub,
  onUploadBusyChange,
  onSubmit,
  onEditSubCategory,
  onSetSubDeleteIndex,
  onClearEdit,
  onReorder,
  subCategoryCounts,
}: {
  open: boolean;
  onClose: () => void;
  subCategoryTarget: ProductTypeInfo | null;
  editingSubIndex: number | null;
  subForm: SubCategoryForm;
  setSubForm: (value: SubCategoryForm) => void;
  subSlugConflict: boolean;
  savingSub: boolean;
  uploadingSub: boolean;
  onUploadBusyChange: (busy: boolean) => void;
  onSubmit: (e: FormEvent) => void;
  onEditSubCategory: (index: number) => void;
  onSetSubDeleteIndex: (index: number) => void;
  onClearEdit: () => void;
  onReorder: (categories: TypeCategory[]) => void;
  subCategoryCounts: Record<string, number> | null;
}) {
  const isEditing = editingSubIndex !== null;
  const editingSub = isEditing ? subCategoryTarget?.categories[editingSubIndex] : undefined;
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (open && editingSubIndex !== null) {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [open, editingSubIndex]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? "Edit Sub-category" : "Add Sub-category"}
      description={
        subCategoryTarget
          ? isEditing
            ? `Update "${subCategoryTarget.categories[editingSubIndex]?.label ?? ""}" in ${subCategoryTarget.label}.`
            : `Add a new sub-category to ${subCategoryTarget.label}.`
          : undefined
      }
      footer={
        <>
          <Button variant="secondary" size="small" type="button" onClick={onClose} disabled={savingSub}>
            Done
          </Button>            <Button
            variant="primary"
            size="small"
            type="submit"
            form="sub-category-form"
            disabled={subSlugConflict || savingSub || uploadingSub}
          >
            {savingSub ? "Saving…" : editingSubIndex !== null ? "Save changes" : "Add sub-category"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <form
          ref={formRef}
          id="sub-category-form"
          onSubmit={onSubmit}
          className={cn(
            "flex flex-col gap-3 rounded-md border p-3 transition-colors",
            isEditing
              ? "border-[var(--border-interactive)] bg-[var(--bg-base)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-[var(--fg-base)]">
              {isEditing ? (
                <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--fg-interactive)]" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              )}
              <span className="truncate">
                {isEditing ? `Editing “${editingSub?.label ?? subForm.label}”` : "New sub-category"}
              </span>
            </span>
            {isEditing && (
              <Button
                variant="ghost"
                size="small"
                type="button"
                onClick={onClearEdit}
              >
                <X className="h-4 w-4" />
                Cancel edit
              </Button>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sub-label">Label</Label>
            <Input
              id="sub-label"
              value={subForm.label}
              onChange={(e) => setSubForm({ ...subForm, label: e.target.value })}
              placeholder="e.g. Dining Tables"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sub-slug">Slug</Label>
            <Input
              id="sub-slug"
              value={subForm.slug}
              onChange={(e) => setSubForm({ ...subForm, slug: e.target.value })}
              placeholder={slugify(subForm.label) || "dining-tables"}
            />
            {subSlugConflict && (
              <p className="text-xs text-[var(--tag-red-text)]">
                This slug is already used by another sub-category in this category.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sub-tagline">Tagline</Label>
            <Input
              id="sub-tagline"
              value={subForm.tagline}
              onChange={(e) => setSubForm({ ...subForm, tagline: e.target.value })}
              placeholder="e.g. Crafted for comfort."
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>Hero Image</Label>
            <div className="flex items-center gap-3">
              {subForm.heroImage ? (
                <img
                  src={subForm.heroImage}
                  alt=""
                  className="h-12 w-12 shrink-0 rounded object-cover bg-[var(--bg-subtle)]"
                />
              ) : null}
              <UploadButton
                onUploaded={(url) => setSubForm({ ...subForm, heroImage: url })}
                onBusyChange={onUploadBusyChange}
                label={subForm.heroImage ? "Replace" : "Upload"}
                preset="hero"
              />
              {subForm.heroImage && (
                <Button
                  variant="ghost"
                  size="small"
                  type="button"
                  onClick={() => setSubForm({ ...subForm, heroImage: "" })}
                >
                  <X className="h-4 w-4" />
                  Remove
                </Button>
              )}
            </div>
          </div>
        </form>
        {subCategoryTarget && subCategoryTarget.categories.length > 0 && (
          <div className="flex flex-col gap-2">
            <Label>Existing sub-categories</Label>
            <div className="flex flex-col gap-1.5">
              <SortableList
                items={subCategoryTarget.categories}
                onReorder={onReorder}
                keyExtractor={(c) => c.slug}
                renderItem={(c, index, dragHandleProps) => (
                  <div
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-md border px-3 py-2 transition-colors",
                      editingSubIndex === index
                        ? "border-[var(--border-interactive)] bg-[var(--bg-base)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <DragHandle handleProps={dragHandleProps} />
                      {c.heroImage && (
                        <img
                          src={c.heroImage}
                          alt=""
                          className="h-7 w-7 shrink-0 rounded object-cover bg-[var(--bg-base)]"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[13px] text-[var(--fg-base)]">{c.label}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className="min-w-6 text-right text-[13px] tabular-nums text-[var(--fg-muted)]"
                        title={`${subCategoryCounts ? (subCategoryCounts[c.slug] ?? 0) : "…"} product(s)`}
                      >
                        {subCategoryCounts ? (subCategoryCounts[c.slug] ?? 0) : "…"}
                      </span>
                      <ActionMenu
                        items={[
                          {
                            label: "Edit",
                            icon: <Pencil className="h-4 w-4" />,
                            onClick: () => onEditSubCategory(index),
                          },
                          {
                            label: "Delete",
                            icon: <Trash2 className="h-4 w-4" />,
                            danger: true,
                            onClick: () => onSetSubDeleteIndex(index),
                          },
                        ]}
                      />
                    </div>
                  </div>
                )}
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export { SubCategoryFormModal };
