import type { CloudSwatch } from "../../electron/cloud-list.mjs";
import { SegmentedControl, useBuiScope } from "@/beautiful";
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
  return <SegmentedControl
    {...useBuiScope("bui-swatches")}
    data-offset={offset}
    label={label}
    value={none && value === null ? "slate" : value}
    disabled={disabled}
    onChange={onChange}
    options={order.map(option => {
      const name = t(plain(option) ? "placeLook.none" : CLOUD_SWATCH_LABEL[option]);
      return {
        value: option,
        dataAttributes: { "data-swatch": option, "aria-label": name, "data-bui-hint": name },
        label: <span className="bui-swatch" aria-hidden style={plain(option) ? undefined : { background: swatchFill(option) }}>
          {plain(option) && <span className="h-[1.5px] w-[60%] -rotate-45 rounded-full bg-current" />}
        </span>,
      };
    })}
  />;
}
