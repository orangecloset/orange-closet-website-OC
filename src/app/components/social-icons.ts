import type { ComponentType } from "react";
import { Facebook, Instagram, Youtube, Twitter } from "lucide-react";
import TikTokIcon from "./TikTokIcon";

export type SocialIcon = ComponentType<{ className?: string }>;

export const SOCIAL_ICONS: { label: string; Icon: SocialIcon }[] = [
  { label: "Facebook", Icon: Facebook },
  { label: "Instagram", Icon: Instagram },
  { label: "YouTube", Icon: Youtube },
  { label: "Twitter", Icon: Twitter },
  { label: "TikTok", Icon: TikTokIcon },
];

export function getSocialIcon(label: string): SocialIcon | undefined {
  return SOCIAL_ICONS.find((i) => i.label.toLowerCase() === label.toLowerCase())?.Icon;
}
