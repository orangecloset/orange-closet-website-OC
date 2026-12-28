import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import {
  Bold,
  ChevronDown,
  Heading,
  Italic,
  Link2,
  List,
  ListOrdered,
  Redo2,
  Table2,
  Underline,
  Undo2,
} from "lucide-react";
import { cn } from "../lib/utils";
import { normalizeRichHtml } from "../../lib/richText";
import { Button, Input, Label } from "./ui";

function ToolbarButton({
  label,
  active,
  disabled,
  hasPopup,
  expanded,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  hasPopup?: "dialog";
  expanded?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      aria-haspopup={hasPopup}
      aria-expanded={hasPopup ? expanded : undefined}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 min-w-7 items-center justify-center gap-1 rounded px-1.5 text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--fg-subtle)]",
        active && "bg-[var(--bg-subtle-hover)] text-[var(--fg-base)]"
      )}
    >
      {children}
    </button>
  );
}

function Separator() {
  return <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />;
}

function MenuItem({
  children,
  onClick,
  disabled,
  danger,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex w-full items-center rounded px-2 py-1.5 text-left text-[13px] transition-colors",
        danger
          ? "text-[var(--tag-red-text)] hover:bg-[var(--tag-red-bg)]"
          : "text-[var(--fg-base)] hover:bg-[var(--bg-subtle-hover)]",
        disabled && "cursor-not-allowed opacity-40 hover:bg-transparent"
      )}
    >
      {children}
    </button>
  );
}

function toInlineHtml(html: string): string {
  return html
    .replace(/<\/p>\s*<p[^>]*>/gi, " ")
    .replace(/^<p[^>]*>/i, "")
    .replace(/<\/p>$/i, "")
    .trim();
}

function normalizeLinkHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../")
  ) {
    return trimmed;
  }
  const href = /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const protocol = new URL(href).protocol;
    return ["http:", "https:", "mailto:", "tel:"].includes(protocol) ? href : null;
  } catch {
    return null;
  }
}

export function RichTextEditor({
  value,
  onChange,
  ariaLabel = "Section content",
  className,
  headingLevels = [2, 3],
  variant = "full",
  placeholder = "Write a short message…",
}: {
  value: string;
  onChange: (html: string) => void;
  ariaLabel?: string;
  className?: string;
  headingLevels?: (1 | 2 | 3 | 4 | 5 | 6)[];
  variant?: "full" | "inline";
  placeholder?: string;
}) {
  const onChangeRef = useRef(onChange);
  const lastHtml = useRef(value);
  const isInline = variant === "inline";
  const [openMenu, setOpenMenu] = useState<"heading" | "table" | "link" | null>(null);
  const [linkDialogEditing, setLinkDialogEditing] = useState(false);
  const [linkHref, setLinkHref] = useState("");
  const [linkError, setLinkError] = useState("");
  const linkInputId = useId();
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number }>({
    left: 0,
  });
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const headingMenuRef = useRef<HTMLDivElement>(null);
  const tableMenuRef = useRef<HTMLDivElement>(null);
  const linkMenuRef = useRef<HTMLDivElement>(null);
  const menuPopRef = useRef<HTMLDivElement>(null);

  const placeMenu = useCallback(
    (trigger: HTMLElement, menu: "heading" | "table" | "link", target: HTMLElement) => {
      const r = trigger.getBoundingClientRect();
      const estimated =
        menu === "table" ? 200 : menu === "link" ? 180 : (headingLevels.length + 1) * 32 + 8;
      const width = menu === "table" ? 208 : menu === "link" ? 320 : 160;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const openUp =
        r.bottom + 4 + estimated > window.innerHeight - 8 &&
        r.top - 4 - estimated >= 8;
      setMenuPos(
        openUp
          ? { bottom: window.innerHeight - r.top + 4, left }
          : { top: r.bottom + 4, left }
      );
      setPortalTarget(target);
      setOpenMenu(menu);
    },
    [headingLevels.length]
  );

  const toggleMenu = (menu: "heading" | "table" | "link") => {
    if (openMenu === menu) {
      setOpenMenu(null);
      return;
    }
    const trigger = (
      menu === "heading" ? headingMenuRef : menu === "table" ? tableMenuRef : linkMenuRef
    ).current;
    if (!trigger) return;
    const target = (trigger.closest(".cms-admin") as HTMLElement) ?? document.body;
    placeMenu(trigger, menu, target);
  };

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const editor = useEditor({
    extensions: isInline
      ? [
          StarterKit.configure({
            heading: false,
            bulletList: false,
            orderedList: false,
            listItem: false,
            blockquote: false,
            code: false,
            codeBlock: false,
            horizontalRule: false,
            hardBreak: false,
            strike: false,
            link: false,
          }),
        ]
      : [
          StarterKit.configure({
            heading: { levels: headingLevels },
            link: { openOnClick: false, autolink: true, linkOnPaste: true },
          }),
          TableKit.configure({
            table: {
              resizable: false,
              lastColumnResizable: false,
              allowTableNodeSelection: true,
            },
          }),
        ],
    content: value,
    onUpdate: ({ editor: current }) => {
      const raw = current.getHTML();
      const html = isInline ? toInlineHtml(raw) : normalizeRichHtml(raw);
      lastHtml.current = html;
      onChangeRef.current(html);
    },
    editorProps: {
      attributes: {
        class: "focus:outline-none",
        "aria-label": ariaLabel,
      },
      handleKeyDown: isInline
        ? (_view, event) => {
            if (event.key === "Enter") return true;
            return false;
          }
        : undefined,
    },
  });

  useEffect(() => {
    if (value === lastHtml.current) return;
    lastHtml.current = value;
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    if (!openMenu) return;
    const triggerRef =
      openMenu === "heading"
        ? headingMenuRef
        : openMenu === "table"
          ? tableMenuRef
          : linkMenuRef;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      const target = portalTarget;
      if (!trigger || !target) return;
      placeMenu(trigger, openMenu, target);
    };
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuPopRef.current?.contains(target)) return;
      setOpenMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
        if (openMenu === "link") {
          linkMenuRef.current?.querySelector("button")?.focus();
        }
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("scroll", updatePosition, true);
    window.addEventListener("resize", updatePosition);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("scroll", updatePosition, true);
      window.removeEventListener("resize", updatePosition);
    };
  }, [openMenu, portalTarget, placeMenu]);

  useEffect(() => {
    if (openMenu === "link") {
      document.getElementById(linkInputId)?.focus();
    }
  }, [linkInputId, openMenu]);

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      link: current.isActive("link"),
      hasSelection: !current.state.selection.empty,
      underline: current.isActive("underline"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      activeHeading: current.isActive("heading"),
      inTable: current.isActive("table"),
      canUndo: current.can().undo(),
      canRedo: current.can().redo(),
    }),
  });

  const runCommand = (command: () => void) => {
    command();
    setOpenMenu(null);
  };

  const toggleLinkPopover = () => {
    if (openMenu === "link") {
      setOpenMenu(null);
      return;
    }
    const trigger = linkMenuRef.current;
    if (!trigger) return;
    const editing = editor.isActive("link");
    setLinkDialogEditing(editing);
    setLinkHref(editor.getAttributes("link").href ?? "");
    setLinkError("");
    const target = (trigger.closest(".cms-admin") as HTMLElement) ?? document.body;
    placeMenu(trigger, "link", target);
  };

  const handleLinkSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const href = normalizeLinkHref(linkHref);
    if (!href) {
      setLinkError("Enter a valid URL or relative path.");
      return;
    }
    if (!editor.chain().focus().extendMarkRange("link").setLink({ href }).run()) {
      setLinkError("Could not apply the link to the selected text.");
      return;
    }
    setOpenMenu(null);
  };

  const handleRemoveLink = () => {
    if (!editor.chain().focus().extendMarkRange("link").unsetLink().run()) {
      setLinkError("Could not remove this link.");
      return;
    }
    setOpenMenu(null);
  };

  return (
    <div
      className={cn(
        "rounded-md bg-[var(--bg-field)] shadow-[var(--borders-base)] transition-shadow focus-within:shadow-[var(--borders-interactive-with-active)]",
        isInline && "rte-inline",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-0.5 border-b border-[var(--border-subtle)] px-1.5 py-1">
        <ToolbarButton
          label="Bold"
          active={state.bold}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="Italic"
          active={state.italic}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic className="h-3.5 w-3.5" />
        </ToolbarButton>
        {!isInline && (
          <div ref={linkMenuRef}>
            <ToolbarButton
              label="Link"
              active={state.link}
              disabled={!state.link && !state.hasSelection}
              hasPopup="dialog"
              expanded={openMenu === "link"}
              onClick={toggleLinkPopover}
            >
              <Link2 className="h-3.5 w-3.5" />
            </ToolbarButton>
          </div>
        )}
        {isInline && (
          <ToolbarButton
            label="Underline"
            active={state.underline}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <Underline className="h-3.5 w-3.5" />
          </ToolbarButton>
        )}
        {isInline && <Separator />}

        {!isInline && (
          <>
            <div ref={headingMenuRef} className="relative">
              <button
                type="button"
                title="Text style"
                aria-label="Text style"
                aria-haspopup="menu"
                aria-expanded={openMenu === "heading"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => toggleMenu("heading")}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded px-1.5 text-[13px] text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]",
                  state.activeHeading && "text-[var(--fg-base)]"
                )}
              >
                <Heading className="h-3.5 w-3.5" />
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>

            <Separator />

            <ToolbarButton
              label="Bullet list"
              active={state.bulletList}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
            >
              <List className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton
              label="Numbered list"
              active={state.orderedList}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
            >
              <ListOrdered className="h-3.5 w-3.5" />
            </ToolbarButton>

            <Separator />

            <div ref={tableMenuRef} className="relative">
              <button
                type="button"
                title="Table options"
                aria-label="Table options"
                aria-haspopup="menu"
                aria-expanded={openMenu === "table"}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => toggleMenu("table")}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded px-1.5 text-[13px] text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]",
                  state.inTable && "text-[var(--fg-base)]"
                )}
              >
                <Table2 className="h-3.5 w-3.5" />
                <span>Table</span>
                <ChevronDown className="h-3 w-3" />
              </button>
            </div>

            <Separator />
          </>
        )}

        <ToolbarButton
          label="Undo"
          disabled={!state.canUndo}
          onClick={() => editor.chain().focus().undo().run()}
        >
          <Undo2 className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="Redo"
          disabled={!state.canRedo}
          onClick={() => editor.chain().focus().redo().run()}
        >
          <Redo2 className="h-3.5 w-3.5" />
        </ToolbarButton>
      </div>

      <div className="relative">
        <EditorContent editor={editor} className="rte-editor" />
        {isInline && !value && (
          <span className="pointer-events-none absolute left-2.5 top-1.5 text-[13px] text-[var(--fg-muted)]">
            {placeholder}
          </span>
        )}
      </div>

      {openMenu &&
        portalTarget &&
        createPortal(
          <div
            ref={menuPopRef}
            role={openMenu === "link" ? "dialog" : "menu"}
            aria-label={openMenu === "link" ? "Link settings" : undefined}
            className={cn(
              "fixed z-[60] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-base)] p-1 shadow-[var(--elevation-flyout)]",
              openMenu === "heading"
                ? "w-40"
                : openMenu === "link"
                  ? "w-80 max-w-[calc(100vw-1rem)]"
                  : "w-52"
            )}
            style={menuPos}
          >
            {openMenu === "heading" ? (
              <>
                <MenuItem
                  onClick={() => runCommand(() => editor.chain().focus().setParagraph().run())}
                >
                  Paragraph
                </MenuItem>
                {headingLevels.map((level) => (
                  <MenuItem
                    key={level}
                    onClick={() =>
                      runCommand(() => editor.chain().focus().toggleHeading({ level }).run())
                    }
                  >
                    Heading {level}
                  </MenuItem>
                ))}
              </>
            ) : openMenu === "table" ? (
              <>
                <MenuItem
                  onClick={() =>
                    runCommand(() =>
                      editor.chain().focus().insertTable({ rows: 1, cols: 2, withHeaderRow: false }).run()
                    )
                  }
                >
                  Insert 1 × 2 table
                </MenuItem>
                <MenuItem
                  disabled={!state.inTable}
                  onClick={() => runCommand(() => editor.chain().focus().addRowAfter().run())}
                >
                  Add row below
                </MenuItem>
                <MenuItem
                  disabled={!state.inTable}
                  onClick={() => runCommand(() => editor.chain().focus().addColumnAfter().run())}
                >
                  Add column to the right
                </MenuItem>
                <MenuItem
                  disabled={!state.inTable}
                  onClick={() => runCommand(() => editor.chain().focus().deleteRow().run())}
                >
                  Delete row
                </MenuItem>
                <MenuItem
                  disabled={!state.inTable}
                  onClick={() => runCommand(() => editor.chain().focus().deleteColumn().run())}
                >
                  Delete column
                </MenuItem>
                <MenuItem
                  danger
                  disabled={!state.inTable}
                  onClick={() => runCommand(() => editor.chain().focus().deleteTable().run())}
                >
                  Delete table
                </MenuItem>
              </>
            ) : (
              <form onSubmit={handleLinkSubmit} className="flex flex-col gap-3 p-2">
                <div className="flex flex-col gap-2">
                  <Label htmlFor={linkInputId}>Link URL</Label>
                  <Input
                    id={linkInputId}
                    value={linkHref}
                    onChange={(event) => {
                      setLinkHref(event.target.value);
                      setLinkError("");
                    }}
                    placeholder="https:// or /page"
                    autoComplete="url"
                    autoFocus
                    aria-invalid={Boolean(linkError)}
                  />
                  {linkError && (
                    <p className="text-xs text-[var(--tag-red-text)]" role="alert">
                      {linkError}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {linkDialogEditing && (
                    <Button
                      variant="danger"
                      size="small"
                      type="button"
                      onClick={handleRemoveLink}
                    >
                      Remove link
                    </Button>
                  )}
                  <div className="ml-auto flex gap-2">
                    <Button
                      variant="secondary"
                      size="small"
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        linkMenuRef.current?.querySelector("button")?.focus();
                      }}
                    >
                      Cancel
                    </Button>
                    <Button variant="primary" size="small" type="submit">
                      {linkDialogEditing ? "Save" : "Add link"}
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </div>,
          portalTarget
        )}
    </div>
  );
}
