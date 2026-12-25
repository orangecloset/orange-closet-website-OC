export const INQUIRY_REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INQUIRY_REF_LENGTH = 6;

export function normalizeInquiryRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length !== INQUIRY_REF_LENGTH) return null;
  for (const ch of cleaned) {
    if (!INQUIRY_REF_ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}
