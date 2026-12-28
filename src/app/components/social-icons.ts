import type { ComponentType } from "react";
import { Facebook, Instagram, Youtube } from "lucide-react";
import { XIcon } from "./icons";
import TikTokIcon from "./TikTokIcon";

export type SocialIcon = ComponentType<{ className?: string }>;

const LABEL_ALIASES: Record<string, string> = {
  twitter: "x/twitter",
  x: "x/twitter",
  "x/twitter": "x/twitter",
};

export function normalizeSocialLabel(label: string): string {
  const key = label.trim().toLowerCase();
  return LABEL_ALIASES[key] ?? key;
}

export const SOCIAL_ICONS: { label: string; Icon: SocialIcon }[] = [
  { label: "Facebook", Icon: Facebook },
  { label: "Instagram", Icon: Instagram },
  { label: "YouTube", Icon: Youtube },
  { label: "X/Twitter", Icon: XIcon },
  { label: "TikTok", Icon: TikTokIcon },
];

export function getSocialIcon(label: string): SocialIcon | undefined {
  const key = normalizeSocialLabel(label);
  return SOCIAL_ICONS.find((i) => normalizeSocialLabel(i.label) === key)?.Icon;
}
