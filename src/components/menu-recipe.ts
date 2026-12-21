export const MENU_SHEET = "bui-flyout flex flex-col gap-0.5 rounded-[var(--radius-menu)] bg-bui-surface p-1.5 text-bui-ink shadow-bui-overlay [&_svg.lucide]:stroke-[1.5]";

export const MENU_ITEM = "flex min-h-[30px] touch:min-h-10 w-full shrink-0 items-center justify-start gap-2 whitespace-nowrap rounded-[8px] px-2 py-1.5 text-start text-[13.5px] leading-[18px] hover:bg-bui-hover focus-visible:bg-bui-hover";

export const MENU_ITEM_SEPARATOR = "mx-1.5 my-0.5 h-px shrink-0 bg-bui-line";

export const MENU_HEADING = "px-2 pb-1 pt-1.5 text-[11.5px] font-medium leading-4 text-bui-faint";

export const MENU_ROW =
  "group flex h-[30px] w-full min-w-0 shrink-0 items-center justify-start gap-2 rounded-[8px] px-2 text-start text-[13px] leading-[18px] text-bui-ink hover:bg-bui-hover focus:bg-bui-hover disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:h-10";

/** Simple mode's rows pair a model name with a second line, so they grow with it instead of clipping at 30px. */
export const SIMPLE_MENU_ROW =
  "group flex min-h-[30px] w-full min-w-0 shrink-0 items-center justify-start gap-2 rounded-[8px] px-2 py-1 text-start text-[13px] leading-[18px] text-bui-ink hover:bg-bui-hover focus:bg-bui-hover disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent touch:min-h-10";

export const SIMPLE_MENU_META = "min-w-0 max-w-full truncate text-[12px] leading-4 text-bui-faint";

export const MENU_LINE = "flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 px-2 text-[13px] leading-[18px] touch:h-10";

export const MENU_GUTTER = "flex size-4 shrink-0 items-center justify-center";

export const MENU_META = "min-w-0 max-w-[45%] shrink truncate text-[12px] leading-4 text-bui-faint";

export const MENU_LABEL = "flex h-6 shrink-0 items-end gap-2 px-2 pb-0.5 text-[11.5px] font-medium leading-4 text-bui-faint";

export const MENU_SEPARATOR = "mx-2 my-[5px] h-px shrink-0 bg-bui-line";

export const MENU_NOTE = "px-2 py-1 text-[12px] leading-4 text-bui-faint";

export const MENU_ICON = "shrink-0 text-bui-muted";

export const MENU_TRAILING = "shrink-0 text-bui-faint rtl:-scale-x-100";

export const MENU_STROKE = 1.5;
