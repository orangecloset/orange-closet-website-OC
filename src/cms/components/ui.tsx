import {
  Fragment,
  isValidElement,
  useState,
  useRef,
  useCallback,
  useEffect,
  type CSSProperties,
  type ReactNode,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  type SelectHTMLAttributes,
} from "react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { Check, CheckCircle2, EllipsisVertical, Eye, EyeOff, ChevronRight, Loader2, X } from "lucide-react";
import { cn } from "../lib/utils";
import { useFocusTrap } from "../../hooks/useFocusTrap";
import { ToastContext, type ToastAction, type ToastType } from "../store/toastContext";

type ToastItem = { id: number; message: string; sticky?: boolean; type?: ToastType; action?: ToastAction };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, sticky?: boolean, type?: ToastType, action?: ToastAction) => {
      const id = ++idRef.current;
      setToasts((prev) => [...prev.filter((t) => !t.sticky), { id, message, sticky, type, action }]);
      if (!sticky) {
        setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, action ? 6000 : 3000);
      }
    },
    []
  );

  const dismissAll = useCallback(() => {
    setToasts([]);
  }, []);

  const dismissWarnings = useCallback(() => {
    setToasts((prev) => prev.filter((t) => t.type !== "warning"));
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, dismissAll, dismissWarnings }}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[200] flex flex-col gap-2 sm:inset-x-auto sm:right-4">
        {toasts.map((t) => {
          const isError = t.type === "error";
          const isWarning = t.type === "warning";
          const interactive = Boolean(t.action);
          const toastClass = `pointer-events-auto flex w-full items-center gap-2.5 rounded-md border px-4 py-2.5 shadow-[var(--elevation-flyout)] sm:w-auto ${
            isError
              ? "border-red-300 bg-red-50"
              : isWarning
              ? "border-orange-300 bg-orange-50"
              : "border-green-300 bg-green-50"
          }${interactive ? " cursor-pointer text-left transition-colors hover:bg-green-100" : ""}`;
          const body = (
            <>
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  isError
                    ? "text-red-600"
                    : isWarning
                    ? "text-orange-600"
                    : "text-green-600"
                }`}
              />
              <span className="text-sm text-gray-900">{t.message}</span>
              {t.action && (
                <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-xs font-medium text-green-700 underline underline-offset-2">
                  {t.action.label}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              )}
            </>
          );
          if (t.action?.to) {
            return (
              <Link key={t.id} to={t.action.to} onClick={() => dismissToast(t.id)} className={toastClass}>
                {body}
              </Link>
            );
          }
          if (t.action?.onClick) {
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  dismissToast(t.id);
                  t.action?.onClick?.();
                }}
                className={toastClass}
              >
                {body}
              </button>
            );
          }
          return (
            <div key={t.id} className={toastClass}>
              {body}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function Checkbox({
  checked,
  onChange,
  disabled,
  label,
  ariaLabel,
  className,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex items-center gap-2 text-[13px] text-[var(--fg-base)]",
        disabled && "cursor-not-allowed opacity-50",
        className
      )}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        aria-label={ariaLabel}
        className="h-4 w-4 rounded border-[var(--border-base)] bg-[var(--bg-field)] text-[var(--bg-interactive)] accent-[var(--bg-interactive)]"
      />
      {label}
    </label>
  );
}

type TabItem = {
  key: string;
  label: string;
  count?: number;
};

export function Tabs({
  items,
  active,
  onChange,
}: {
  items: TabItem[];
  active: string;
  onChange: (key: string) => void;
}) {
  return (
    <div className="flex gap-0 overflow-x-auto border-b border-[var(--border-subtle)] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => onChange(item.key)}
          className={cn(
            "relative shrink-0 px-3 py-2.5 text-[13px] font-medium transition-colors sm:px-4",
            active === item.key
              ? "text-[var(--fg-base)]"
              : "text-[var(--fg-muted)] hover:text-[var(--fg-base)]"
          )}
        >
          <span className="flex items-center gap-1.5">
            {item.label}
            {item.count !== undefined && (
              <span
                className={cn(
                  "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-medium",
                  active === item.key
                    ? "bg-[var(--bg-interactive)] text-[var(--fg-on-color)]"
                    : "bg-[var(--bg-subtle)] text-[var(--fg-muted)]"
                )}
              >
                {item.count}
              </span>
            )}
          </span>
          {active === item.key && (
            <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[var(--bg-interactive)]" />
          )}
        </button>
      ))}
    </div>
  );
}

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "transparent";
type ButtonSize = "small" | "base" | "large" | "header";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--button-inverted)] text-[var(--contrast-fg-primary)] shadow-[var(--buttons-inverted)] hover:bg-[var(--button-inverted-hover)] active:bg-[var(--button-inverted-pressed)]",
  secondary:
    "bg-[var(--button-neutral)] text-[var(--fg-base)] shadow-[var(--buttons-neutral)] hover:bg-[var(--button-neutral-hover)] active:bg-[var(--button-neutral-pressed)]",
  danger:
    "bg-[var(--button-danger)] text-[var(--fg-on-color)] shadow-[var(--buttons-danger)] hover:bg-[var(--button-danger-hover)] active:bg-[var(--button-danger-pressed)]",
  ghost: "text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]",
  transparent:
    "bg-[var(--button-transparent)] text-[var(--fg-subtle)] hover:bg-[var(--button-transparent-hover)] hover:text-[var(--fg-base)]",
};

const buttonSizes: Record<ButtonSize, string> = {
  small: "px-2.5 py-1.5 text-[13px] sm:px-2 sm:py-1",
  base: "px-3 py-2 text-[13px] sm:py-1.5",
  large: "px-4 py-2.5 text-sm",
  header: "h-9 px-3 text-[13px] sm:h-[30px]",
};

export function Button({
  variant = "secondary",
  size = "base",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "relative inline-flex w-fit shrink-0 items-center justify-center gap-x-1.5 overflow-hidden whitespace-nowrap rounded-md font-medium outline-none transition-colors disabled:cursor-not-allowed disabled:border-[var(--border-base)] disabled:bg-[var(--bg-disabled)] disabled:text-[var(--fg-disabled)] disabled:shadow-[var(--buttons-neutral)]",
        buttonVariants[variant],
        buttonSizes[size],
        className
      )}
      {...props}
    />
  );
}

export type BadgeColor = "grey" | "green" | "red" | "blue" | "orange";
export type BadgeSize = "2xsmall" | "xsmall" | "small" | "base" | "large";

const badgeColors: Record<BadgeColor, string> = {
  grey: "bg-[var(--tag-neutral-bg)] text-[var(--tag-neutral-text)] border-[var(--tag-neutral-border)]",
  green: "bg-[var(--tag-green-bg)] text-[var(--tag-green-text)] border-[var(--tag-green-border)]",
  red: "bg-[var(--tag-red-bg)] text-[var(--tag-red-text)] border-[var(--tag-red-border)]",
  blue: "bg-[var(--tag-blue-bg)] text-[var(--tag-blue-text)] border-[var(--tag-blue-border)]",
  orange: "bg-[var(--tag-orange-bg)] text-[var(--tag-orange-text)] border-[var(--tag-orange-border)]",
};

const badgeSizes: Record<BadgeSize, string> = {
  "2xsmall": "h-5 w-16 px-1 text-[12px]",
  xsmall: "h-6 w-[88px] px-1 text-[12px]",
  small: "h-7 w-24 px-2 text-[12px]",
  base: "h-8 w-28 px-3 text-[12px]",
  large: "h-10 w-32 px-4 text-[13px]",
};

export function Badge({
  color = "grey",
  size = "xsmall",
  children,
  className,
}: {
  color?: BadgeColor;
  size?: BadgeSize;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center gap-x-0.5 whitespace-nowrap rounded-md border font-medium text-center",
        badgeColors[color],
        badgeSizes[size],
        className
      )}
    >
      {children}
    </span>
  );
}

export function Container({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "w-full overflow-x-auto divide-y divide-[var(--border-subtle)] rounded-lg bg-[var(--bg-base)] p-0 shadow-[var(--elevation-card-rest)]",
        className
      )}
    >
      {children}
    </div>
  );
}

export function Header({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="truncate text-base font-medium text-[var(--fg-base)]">{title}</h2>
        {subtitle && (
          <p className="text-sm text-[var(--fg-subtle)]">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0 sm:flex-nowrap">
          {actions}
        </div>
      )}
    </div>
  );
}

export function Label({
  children,
  htmlFor,
  className,
}: {
  children: ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={cn("text-sm font-medium text-[var(--fg-base)]", className)}>
      {children}
    </label>
  );
}

const fieldBase =
  "relative w-full appearance-none rounded-md bg-[var(--bg-field)] text-[13px] text-[var(--fg-base)] shadow-[var(--borders-base)] outline-none transition-colors placeholder:text-[var(--fg-muted)] hover:bg-[var(--bg-field-hover)] focus-visible:shadow-[var(--borders-interactive-with-active)] disabled:cursor-not-allowed disabled:bg-[var(--bg-disabled)] disabled:text-[var(--fg-disabled)] disabled:placeholder:text-[var(--fg-disabled)]";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn("h-9 px-2 py-1.5 sm:h-8", fieldBase, className)}
      {...props}
    />
  );
}

export function Textarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn("min-h-[80px] max-h-[200px] px-2 py-1.5", fieldBase, className)}
      {...props}
    />
  );
}

export function Select({
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn("h-9 px-2 py-1.5 sm:h-8", fieldBase, className)}
      {...props}
    >
      {children}
    </select>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full outline-none transition-colors focus-visible:shadow-[var(--borders-focus)] disabled:cursor-not-allowed disabled:opacity-50",
        checked ? "bg-[var(--bg-interactive)]" : "bg-[var(--bg-switch-off)] hover:bg-[var(--bg-switch-off-hover)]"
      )}
    >
      <span
        className={cn(
          "pointer-events-none h-[14px] w-[14px] rounded-full bg-[var(--fg-on-color)] shadow-[var(--details-switch-handle)] transition-transform",
          checked ? "translate-x-[16px]" : "translate-x-[2px]"
        )}
      />
    </button>
  );
}

export type ActionItem = {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  onClick?: () => void;
  to?: string;
};

export function ActionMenu({ items }: { items: ActionItem[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const MENU_WIDTH = 160;

  const updatePosition = useCallback(() => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const menuHeight = items.length * 34 + 8;
    const left = Math.max(
      8,
      Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8)
    );
    const top =
      rect.bottom + menuHeight > window.innerHeight - 8
        ? Math.max(8, rect.top - menuHeight - 4)
        : rect.bottom + 4;
    setPos({ top, left });
  }, [items.length]);

  const toggle = () => {
    if (!open) {
      updatePosition();
      setPortalTarget(
        ref.current?.closest(".cms-admin") as HTMLElement ?? document.body
      );
    }
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        ref.current &&
        !ref.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      )
        setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleReposition = () => updatePosition();
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    document.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open, updatePosition]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={toggle}
        aria-label="Actions"
        className="flex h-fit w-fit items-center justify-center rounded-sm p-1.5 text-[var(--fg-muted)] outline-none transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] focus-visible:shadow-[var(--borders-focus)] sm:p-1"
      >
        <EllipsisVertical className="h-4 w-4" />
      </button>
      {open &&
        portalTarget &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[60] min-w-[160px] rounded-lg bg-[var(--bg-base)] p-1 shadow-[var(--elevation-flyout)]"
            style={{ top: `${pos.top}px`, left: `${pos.left}px` }}
          >
            {items.map((item, index) => {
              const content = (
                <>
                  {item.icon}
                  <span>{item.label}</span>
                </>
              );
              const className = cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors",
                item.danger
                  ? "text-[var(--tag-red-text)] hover:bg-[var(--tag-red-bg)]"
                  : "text-[var(--fg-base)] hover:bg-[var(--bg-subtle-hover)]"
              );
              return (
                <div key={index}>
                  {item.to ? (
                    <Link
                      to={item.to}
                      className={className}
                      onClick={() => setOpen(false)}
                    >
                      {content}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={className}
                      onClick={() => {
                        setOpen(false);
                        item.onClick?.();
                      }}
                    >
                      {content}
                    </button>
                  )}
                </div>
              );
            })}
          </div>,
          portalTarget
        )}
    </div>
  );
}

function hasRenderableContent(node: ReactNode): boolean {
  if (node === null || node === undefined || typeof node === "boolean") return false;
  if (typeof node === "string") return node.trim().length > 0;
  if (typeof node === "number") return true;
  if (Array.isArray(node)) return node.some(hasRenderableContent);
  if (isValidElement(node)) {
    if (node.type === Fragment) {
      return hasRenderableContent((node.props as { children?: ReactNode }).children);
    }
    return true;
  }
  return true;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  bodyClassName,
  fullScreen = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  bodyClassName?: string;
  fullScreen?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const hasBody = hasRenderableContent(children);
  useFocusTrap(dialogRef, open, onClose);
  if (!open) return null;
  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex justify-center",
        fullScreen ? "items-stretch" : "items-end sm:items-center sm:p-4"
      )}
    >
      <div className="absolute inset-0 bg-[var(--bg-overlay)]" onClick={onClose} aria-hidden />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "relative flex w-full flex-col overflow-hidden bg-[var(--bg-base)] shadow-[var(--elevation-modal)] outline-none",
          fullScreen
            ? "h-[100dvh] max-h-[100dvh] max-w-none rounded-none"
            : "max-h-[90dvh] max-w-md rounded-t-xl sm:max-h-full sm:rounded-xl md:max-w-xl"
        )}
      >
        <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-base)] px-4 py-4 sm:px-6 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-medium text-[var(--fg-base)]">{title}</h3>
            {description && <p className="mt-1 text-sm text-[var(--fg-subtle)]">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {hasBody && (
          <div className={cn("flex-1 overflow-y-auto px-4 py-4 sm:px-6", bodyClassName)}>{children}</div>
        )}
        {footer && (
          <div
            className={cn(
              "flex shrink-0 flex-wrap items-center justify-end gap-2 bg-[var(--bg-base)] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4",
              hasBody && "border-t border-[var(--border-subtle)]"
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function SlideToConfirm({
  onConfirm,
  label = "Slide to confirm",
  confirmedLabel = "Confirmed",
  loadingLabel = "Recording…",
  disabled = false,
  className,
}: {
  onConfirm: () => void;
  label?: string;
  confirmedLabel?: string;
  loadingLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const THUMB_PX = 44;
  const PAD_PX = 0;
  const THRESHOLD = 0.9;

  const trackRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const progressRef = useRef(0);
  const startRef = useRef({ x: 0, p: 0 });
  const travelRef = useRef(1);

  const applyProgress = (value: number) => {
    const clamped = Math.min(1, Math.max(0, value));
    progressRef.current = clamped;
    setProgress(clamped);
  };

  const confirm = () => {
    setConfirmed(true);
    applyProgress(1);
    onConfirm();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || confirmed) return;
    const el = trackRef.current;
    if (!el) return;
    travelRef.current = Math.max(1, el.clientWidth - THUMB_PX - PAD_PX * 2);
    startRef.current = { x: e.clientX, p: progressRef.current };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled || confirmed) return;
    const delta = e.clientX - startRef.current.x;
    applyProgress(startRef.current.p + delta / travelRef.current);
  };

  const finishDrag = () => {
    if (!dragging) return;
    setDragging(false);
    if (progressRef.current >= THRESHOLD) confirm();
    else applyProgress(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || confirmed) return;
    let next = progressRef.current;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next += 0.1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next -= 0.1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = 1;
    else if (e.key === "Enter" || e.key === " ") next = 1;
    else return;
    e.preventDefault();
    applyProgress(Math.round(next * 10) / 10);
    if (progressRef.current >= THRESHOLD) confirm();
  };

  const loading = confirmed && disabled;
  const settled = confirmed;
  const labelOpacity = settled ? 1 : Math.max(0, 1 - progress * 2);

  return (
    <div
      ref={trackRef}
      className={cn(
        "relative h-11 w-full overflow-hidden rounded-full border border-[var(--border-base)] bg-[var(--bg-subtle)] outline-none",
        !settled && !disabled && "cursor-grab",
        dragging && "cursor-grabbing",
        disabled && !settled && "opacity-60",
        className
      )}
    >
      <div
        aria-hidden
        className="absolute inset-y-0 left-0 bg-[var(--button-inverted-pressed)]"
        style={{ width: `calc(${PAD_PX + THUMB_PX / 2}px + (100% - ${PAD_PX * 2 + THUMB_PX}px) * ${progress})` }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 flex items-center justify-center text-[13px] font-medium text-[var(--fg-muted)] transition-opacity"
        style={{ opacity: labelOpacity }}
      >
        {settled ? (loading ? loadingLabel : confirmedLabel) : label}
      </span>
      <div
        role="slider"
        tabIndex={disabled && !settled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        aria-valuetext={settled ? confirmedLabel : `${Math.round(progress * 100)}%`}
        aria-disabled={disabled && !settled}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={handleKeyDown}
        className="absolute inset-y-0 flex w-11 touch-none items-center justify-center rounded-full bg-[var(--button-inverted)] text-[var(--contrast-fg-primary)] shadow-[var(--elevation-flyout)] transition-[left] duration-300 ease-out select-none"
        style={{
          left: `calc(${PAD_PX}px + (100% - ${PAD_PX * 2 + THUMB_PX}px) * ${progress})`,
          transitionDuration: dragging ? "0ms" : undefined,
        }}
      >
        {loading ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : settled ? (
          <Check className="h-4 w-4" />
        ) : (
          <ChevronRight className="h-4 w-4" />
        )}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Delete",
  confirmKeyword,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  confirmKeyword?: string;
  children?: ReactNode;
}) {
  const [keyword, setKeyword] = useState("");
  useEffect(() => {
    if (!open) setKeyword("");
  }, [open]);
  const confirmed = !confirmKeyword || keyword === confirmKeyword;
  const hasBody = hasRenderableContent(children) || Boolean(confirmKeyword);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" size="small" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="small"
            disabled={!confirmed}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {hasBody ? (
        <div className="flex flex-col gap-4">
          {children}
          {confirmKeyword && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="confirm-keyword-input" className="text-[var(--tag-red-text)]">
                Type <span className="font-semibold">{confirmKeyword}</span> to confirm
              </Label>
              <Input
                id="confirm-keyword-input"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder={confirmKeyword}
                autoComplete="off"
                className="border border-[var(--tag-red-border)] text-[var(--tag-red-text)] placeholder:text-[var(--tag-red-text)]/50"
              />
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}

export function StatCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="rounded-lg bg-[var(--bg-base)] px-4 py-3 shadow-[var(--elevation-card-rest)] sm:px-6 sm:py-4">
      <p className="text-xs text-[var(--fg-muted)] sm:text-[13px]">{label}</p>
      <p className="mt-1 text-lg font-medium text-[var(--fg-base)]">{value}</p>
      {hint && <p className="mt-1 text-xs text-[var(--fg-disabled)]">{hint}</p>}
    </div>
  );
}

export function MobileList({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col divide-y divide-[var(--border-subtle)] md:hidden", className)}>
      {children}
    </div>
  );
}

export function PasswordInput({
  className,
  style,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        type="text"
        autoComplete="one-time-code"
        className={cn("pr-9 sm:pr-8", className)}
        style={{ WebkitTextSecurity: visible ? "none" : "disc", ...style } as CSSProperties}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? "Hide password" : "Show password"}
        className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center border-l border-[var(--border-base)] text-[var(--fg-muted)] outline-none transition-colors hover:text-[var(--fg-base)] focus-visible:shadow-[var(--borders-focus)] sm:h-8 sm:w-8"
      >
        {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
