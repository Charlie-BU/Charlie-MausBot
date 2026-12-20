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

/** An app's logo, then its site's favicon, then its initials. */
export function ServiceIcon({ card, className = "size-11" }: { card: Pick<ToolkitCard, "logo" | "domain" | "label">; className?: string }) {
  const [stage, setStage] = useState(card.logo ? 0 : card.domain ? 1 : 2);
  if (stage === 0 && card.logo) {
    return (
      <img
        src={card.logo}
        alt=""
        loading="lazy"
        className={cn("rounded-bui-card object-contain", className)}
        onError={() => setStage(1)}
      />
    );
  }
  if (stage === 1 && card.domain) {
    return (
      <img
        src={`https://www.google.com/s2/favicons?domain=${card.domain}&sz=64`}
        alt=""
        loading="lazy"
        className={cn("rounded-bui-card object-contain", className)}
        onError={() => setStage(2)}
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
