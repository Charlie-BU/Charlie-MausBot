import { useState } from "react";
import { cn } from "@/lib/cn";

/** One connectable app as the Apps catalog lists it. */
export interface ToolkitCard {
  slug: string;
  label: string;
  blurb: string;
  logo: string | null;
  noAuth?: boolean;
  domain: string | null;
  categories?: string[];
}

/** Use the catalog logo or initials without sending the app's domain to a third party. */
export function ServiceIcon({ card, className = "size-11" }: { card: Pick<ToolkitCard, "logo" | "domain" | "label">; className?: string }) {
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  if (card.logo && card.logo !== failedLogo) {
    return (
      <img
        src={card.logo}
        alt=""
        loading="lazy"
        className={cn("rounded-bui-card object-contain", className)}
        onError={() => setFailedLogo(card.logo)}
      />
    );
  }
  const parts = card.label.trim().split(/\s+/);
  const letters = parts.slice(0, 2).map((part) => Array.from(part)[0] ?? "").join("").toUpperCase();
  return (
    <div aria-hidden="true" className={cn("flex items-center justify-center rounded-bui-card bg-bui-canvas font-semibold text-bui-muted", letters.length > 1 ? "text-[11px]" : "text-[14px]", className)}>
      {letters}
    </div>
  );
}
