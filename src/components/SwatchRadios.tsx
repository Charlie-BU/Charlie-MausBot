import type { CloudSwatch } from "../../electron/cloud-list.mjs";
import { useBuiScope } from "@/beautiful/provider";
import { CLOUD_SWATCH_LABEL, CLOUD_SWATCH_ORDER, swatchFill } from "@/lib/cloud-extra";
import { t } from "@/lib/i18n";


/** The six swatches a Cloud's colour is chosen from, as one radio group: arrow keys move the choice, Tab leaves it.
 * `value` null: none of them yet (the first one takes the focus). `offset`: the surface the ring sits on. `none`: the
 * plain swatch is offered as None, an empty circle, where it means no colour at all (a place's look), not Slate. */
export function SwatchRadios({ value, onChange, label, disabled = false, offset = "panel", none = false }: {
  value: CloudSwatch | null; onChange: (swatch: CloudSwatch) => void; label: string; disabled?: boolean; offset?: "panel" | "card" | "menu"; none?: boolean;
}) {
  const plain = (option: CloudSwatch) => none && option === "slate";
  // With None offered it comes first, and it is the choice while there is no colour.
  const order = none ? (["slate", ...CLOUD_SWATCH_ORDER.filter((option) => option !== "slate")] as CloudSwatch[]) : CLOUD_SWATCH_ORDER;
  const chosen = (option: CloudSwatch) => option === value || (none && value === null && option === "slate");
  const focusable = value ?? order[0];
  return <div role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} data-offset={offset} {...useBuiScope("bui-swatches")}>
    {order.map((option) => <button key={option} type="button" role="radio" aria-checked={chosen(option)}
      aria-label={t(plain(option) ? "placeLook.none" : CLOUD_SWATCH_LABEL[option])} title={t(plain(option) ? "placeLook.none" : CLOUD_SWATCH_LABEL[option])}
      data-swatch={option} disabled={disabled} onClick={() => onChange(option)}
      onKeyDown={(event) => {
        const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
        const delta = event.key === (rtl ? "ArrowLeft" : "ArrowRight") || event.key === "ArrowDown" ? 1 :
          event.key === (rtl ? "ArrowRight" : "ArrowLeft") || event.key === "ArrowUp" ? -1 : 0;
        if (!delta && event.key !== "Home" && event.key !== "End") return;
        event.preventDefault();
        const next = order[event.key === "Home" ? 0 : event.key === "End" ? order.length - 1 : (order.indexOf(option) + delta + order.length) % order.length]!;
        onChange(next);
        (event.currentTarget.parentElement?.querySelector(`[data-swatch="${next}"]`) as HTMLElement | null)?.focus();
      }}
      tabIndex={option === focusable ? 0 : -1}
      className="bui-swatch"
      style={plain(option) ? undefined : { background: swatchFill(option) }}>
      {plain(option) && <span aria-hidden="true" className="h-[1.5px] w-[60%] -rotate-45 rounded-full bg-current" />}
    </button>)}
  </div>;
}
