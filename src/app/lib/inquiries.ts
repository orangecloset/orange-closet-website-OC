import { getCatalogToken } from "./access";

export type InquiryRequestItem = {
  productId: string;
  colorName: string;
  size: string;
  quantity: number;
};

export type CreateInquiryResult = {
  ref: string;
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
    body: JSON.stringify({ items }),
  });

  const data = (await res.json().catch(() => null)) as {
    ref?: unknown;
    error?: unknown;
  } | null;

  if (!res.ok || typeof data?.ref !== "string") {
    const message =
      typeof data?.error === "string" && data.error.trim()
        ? data.error
        : "Couldn't start your inquiry. Please try again.";
    throw new Error(message);
  }

  return { ref: data.ref };
}
