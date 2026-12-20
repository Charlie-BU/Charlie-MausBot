import { BuiButton } from "@/beautiful";
// One section of the Apps page (PluginsPanel.tsx): its title, a note beside it, View all, and its apps in a grid.
export function AppsSection({ id, title, note, viewAll, after, children }: {
  id: string;
  title: string;
  note?: string;
  viewAll?: { label: string; onClick: () => void };
  after?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} data-apps-section={id}>
      <div className="mb-2.5 flex min-h-6 items-center justify-between gap-2">
        <h3 id={id} className="min-w-0 text-[13px] font-semibold leading-5 text-bui-ink">
          {title}
          {note && <span className="ms-2 text-[12px] font-normal text-bui-muted">{note}</span>}
        </h3>
        {viewAll && (
          <BuiButton variant="link"
            onClick={viewAll.onClick}
            className="inline-flex items-center gap-1"
          >
            {viewAll.label}
          </BuiButton>
        )}
      </div>
      <div className="bui-catalog-grid">{children}</div>
      {after}
    </section>
  );
}
