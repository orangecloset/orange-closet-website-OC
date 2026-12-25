import { getCatalogToken } from "./access";

const CLIENT_KEY_STORAGE = "orange-closet-inquiry-client";
const CLIENT_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

function createClientKey(): string {
  try {
    if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getInquiryClientKey(): string {
  try {
    const existing = localStorage.getItem(CLIENT_KEY_STORAGE);
    if (existing && CLIENT_KEY_PATTERN.test(existing)) return existing;
    const generated = createClientKey();
    localStorage.setItem(CLIENT_KEY_STORAGE, generated);
    return generated;
  } catch {
    return createClientKey();
  }
}

export type InquiryRequestItem = {
  productId: string;
  colorName: string;
  size: string;
  quantity: number;
};

export type CreateInquiryResult = {
  ref: string;
  expiresAt: string;
  reused: boolean;
};

export async function createInquiry(
  items: InquiryRequestItem[]
): Promise<CreateInquiryResult> {
  const token = getCatalogToken();
  if (!token) {
    throw new Error("Your catalog access has expired. Please reopen the store link.");
  }

  const res = await fetch("/api/inquiries", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Catalog-Token": token,
    },
    body: JSON.stringify({ clientKey: getInquiryClientKey(), items }),
  });

  const data = (await res.json().catch(() => null)) as {
    ref?: unknown;
    expiresAt?: unknown;
    reused?: unknown;
    error?: unknown;
  } | null;

  if (!res.ok || typeof data?.ref !== "string") {
    const message =
      typeof data?.error === "string" && data.error.trim()
        ? data.error
        : "Couldn't start your inquiry. Please try again.";
    throw new Error(message);
  }

  return {
    ref: data.ref,
    expiresAt: typeof data.expiresAt === "string" ? data.expiresAt : "",
    reused: Boolean(data.reused),
  };
}
