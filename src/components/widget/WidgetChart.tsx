import { ChevronDown, Table2 } from "lucide-react";
import { BuiButton } from "@/beautiful";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Result } from "vega-embed";
import { useColorScheme } from "@/lib/color-scheme";
import { t } from "@/lib/i18n";
import { vegaConfig } from "../../../shared/vega-config";
import type { WidgetNode } from "../../../shared/widget";
import { WIDGET_CHART_WIDTH, widgetChartHeight, widgetChartSpec } from "../../../shared/widget-chart";
import { boxStyle } from "./widget-style";

export function WidgetChart({ node }: { node: WidgetNode }) {
  const theme = useColorScheme();
  const host = useRef<HTMLDivElement>(null);
  const drawn = useRef<Result | null>(null);
  const [width, setWidth] = useState(WIDGET_CHART_WIDTH);
  const [failed, setFailed] = useState<string | null>(null);
  const specText = useMemo(() => JSON.stringify(widgetChartSpec(node)), [node]);
  const height = widgetChartHeight(node, width);
  const size = useRef({ width, height });
  size.current = { width, height };

  useEffect(() => {
    const element = host.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [specText]);

  useEffect(() => {
    const element = host.current;
    const spec = JSON.parse(specText) as Record<string, unknown> | null;
    if (!element || !spec) return;
    let alive = true;
    setFailed(null);
    void (async () => {
      const { default: embed } = await import("vega-embed");
      if (!alive) return;
      const target = document.createElement("div");
      element.replaceChildren(target);
      const result = await embed(target, { ...spec, ...size.current } as Parameters<typeof embed>[1], { actions: false, ast: true, config: vegaConfig(theme) });
      if (!alive) { result.finalize(); return; }
      drawn.current = result;
    })().catch((cause) => {
      if (alive) setFailed(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      alive = false;
      drawn.current?.finalize();
      drawn.current = null;
      element.replaceChildren();
    };
  }, [specText, theme]);

  useEffect(() => {
    void drawn.current?.view.width(width).height(height).resize().runAsync().catch(() => undefined);
  }, [width, height]);

  if (specText === "null") return null;
  const series = node.series as Array<{ label?: string; dataKey: string }>;
  const label = t("widget.chart.label", {
    series: series.map(item => item.label ?? item.dataKey).join(", "), count: (node.data as unknown[]).length,
  });
  const { height: _height, aspectRatio: _ratio, ...box } = boxStyle(node);
  return (
    <div className="min-w-0" style={box}>
      <div
        ref={host}
        role="img"
        aria-label={label}
        style={{ height }}
      />
      {failed && <p role="alert" className="mt-1 text-[12px] text-bui-danger">{t("data.chart.failed", { reason: failed })}</p>}
      <ChartValues node={node} label={label} series={series} />
    </div>
  );
}

function ChartValues({ node, label, series }: {
  node: WidgetNode;
  label: string;
  series: Array<{ label?: string; dataKey: string }>;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const xKey = (node.xAxis as { dataKey?: string } | undefined)?.dataKey;
  const rows = node.data as Array<Record<string, unknown>>;
  return (
    <div className="mt-1">
      <BuiButton variant="text" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1.5 rounded-bui-control px-1.5 py-1 text-[12px] font-medium text-bui-muted">
        <Table2 aria-hidden="true" size={13} />{t("data.view.table")}
        <ChevronDown aria-hidden="true" size={13} className={open ? "rotate-180" : undefined} />
      </BuiButton>
      <div id={id} hidden={!open} tabIndex={0} role="region" aria-label={label}
        className="mt-1 max-h-60 overflow-auto rounded-bui-control border border-bui-line focus-visible:outline-bui-brand">
        {open && (
          <table className="w-full text-end text-[12px] tabular-nums" aria-label={label}>
            <thead className="sticky top-0 bg-bui-inset text-bui-muted">
              <tr>
                <th scope="col" className="px-2.5 py-1.5 text-start font-medium">{xKey || "#"}</th>
                {series.map((item, i) => <th key={i} scope="col" className="px-2.5 py-1.5 text-end font-medium">{item.label ?? item.dataKey}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-bui-soft">
              {rows.map((row, index) => {
                const x = xKey ? row[xKey] : undefined;
                return <tr key={index} className="hover:bg-bui-hover">
                  <th scope="row" className="px-2.5 py-1.5 text-start font-medium">{typeof x === "string" || typeof x === "number" ? x : index + 1}</th>
                  {series.map((item, i) => {
                    const value = row[item.dataKey];
                    return <td key={i} className="px-2.5 py-1.5 text-end">{typeof value === "number" && Number.isFinite(value) ? value : "—"}</td>;
                  })}
                </tr>;
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
