import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { avatarMarks } from "@/lib/avatar-marks";
import type { MausColor, MausMotion, MausState } from "@/lib/mascot";
import type { Bot } from "@/state/store";
import { GlyphAvatar } from "./GlyphAvatar";

type FaceProps = {
  size?: number;
  state?: MausState;
  animated?: boolean;
  label?: string;
  motion?: MausMotion;
  motionKey?: number;
  trackPointer?: boolean;
};

export type BotAvatarProps = FaceProps & {
  readable?: boolean;
  hovered?: boolean;
  bot: Pick<Bot, "color"> & Partial<Pick<Bot, "name" | "defaultBot" | "mascotBody" | "activity" | "threadId" | "busy" | "messages">>;
};

export function BotAvatar(props: BotAvatarProps) {
  return <GlyphAvatar {...props} />;
}

export function MausAvatar({ color, ...props }: FaceProps & { color: MausColor }) {
  return <GlyphAvatar {...props} bot={{ color, mascotBody: color === "chrome" ? "glyph-wedge-orange" : undefined }} />;
}

export function InitialsAvatar({
  initials,
  avatarUrl,
  size = 32,
  fallback,
  fontSize,
  className,
}: {
  initials: string;
  avatarUrl?: string;
  size?: number | "100%";
  className?: string;
  /** drawn instead of the initials, for a person with no name or email to take them from */
  fallback?: ReactNode;
  fontSize?: number;
}) {
  // A picture that is gone (a restored backup carries the address, not the file) falls back to the initials.
  const [failed, setFailed] = useState<string | null>(null);
  if (avatarUrl && failed !== avatarUrl) {
    return <img {...avatarMarks("person", "picture")} src={avatarUrl} alt="" onError={() => setFailed(avatarUrl)} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />;
  }
  return (
    <div
      {...avatarMarks("person", "initials")}
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-raised text-ink-secondary font-medium", className)}
      style={{ width: size, height: size, fontSize: fontSize ?? (typeof size === "number" ? size * 0.38 : undefined) }}
    >
      {fallback ?? initials}
    </div>
  );
}
