import { createContext, useContext } from "react";

export type ToastType = "success" | "error" | "warning";

export type ToastAction = {
  label: string;
  to?: string;
  onClick?: () => void;
};

export type ToastContextValue = {
  showToast: (message: string, sticky?: boolean, type?: ToastType, action?: ToastAction) => void;
  dismissAll: () => void;
  dismissWarnings: () => void;
};

export const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
