import { BuiButton } from "@/beautiful";
import type { CSSProperties } from "react";
import { cn } from "@/lib/cn";
import type { MausMotion, MausState } from "@/lib/mascot";

export interface BeatProps {
  onNext: () => void;
  onSkip: () => void;
  setMascot: (state: MausState) => void;
  bump: (motion: Exclude<MausMotion, "none">) => void;
}

export const inputClass = "bui-input w-full";

export function staggerIndex(i: number): CSSProperties {
  return { "--i": i } as CSSProperties;
}

export function PrimaryButton({
  children,
  className,
  ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return (
    <BuiButton variant="primary" block data-primary="" {...rest} className={cn("shrink-0", className)}>
      {children}
    </BuiButton>
  );
}

export function QuietButton({
  children,
  className,
  ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type">) {
  return (
    <BuiButton variant="ghost" size="xs" {...rest} className={cn("text-bui-muted hover:text-bui-ink", className)}>
      {children}
    </BuiButton>
  );
}
