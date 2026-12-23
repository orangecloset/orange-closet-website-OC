export function buildMessengerUrl(baseUrl: string, message: string): string | null {
  const trimmed = baseUrl.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const isMme = /^(www\.)?m\.me$/i.test(url.hostname);
    if (!isMme) return trimmed;
    const cleaned = trimmed
      .replace(/([?&])text=[^&]*/gi, "$1")
      .replace(/[?&]$/, "");
    const separator = cleaned.includes("?") ? "&" : "?";
    return `${cleaned}${separator}text=${encodeURIComponent(message)}`;
  } catch {
    return null;
  }
}
