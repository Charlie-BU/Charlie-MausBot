# OpenMausBot design rules

These are the rules for how OpenMausBot looks, reads and behaves. They cover
the desktop and web app in `src/`, and shared motion-continuity rules also apply
to the native iOS client in [`apps/ios/`](apps/ios/REVIEW.md). Every UI change
follows them, whoever writes it: a maintainer, a first-time contributor or a
coding agent.

They are rules, not suggestions. A reviewer can point at a section number and
ask for a change. If a rule stops you from doing the right thing, change the
rule in the same PR and say why in the description. Don't quietly break it.

OpenMausBot uses **Beautiful UI** ([`src/beautiful/`](src/beautiful/)): a
zero-external-UI-dependency desktop design system built on Light + Dark +
System `oklch` tokens (`var(--b-*)`), crisp `1px` hairline rings, monochrome
controls, dashed architectural seams, portal-safe `.bui` scoping, and tactile
GPU motion.

Older screens that have not been migrated yet still sit on legacy skin tokens
in [`src/styles.css`](src/styles.css). Every new screen and every redesigned
surface uses Beautiful UI inside a Beautiful UI scope; migrate surfaces cleanly by
route or panel boundary (`.bui`) as you touch them rather than sweeping
unrelated files in one PR. Let Tailwind handle layout utilities (`flex`,
`grid`, `gap-*`, `p-*`, `min-w-0`, `truncate`) and let Beautiful UI own every
surface, border, hairline ring, typography colour and interactive primitive.
Keep `beautiful.css` imported after Tailwind base rules so `.bui-*` primitives
always win cleanly.

Several rules are enforced by tests and scripts;
[section 13](#13-what-the-checks-enforce) lists them. The rest rely on review.

## 1. Principles

1. **Calm by default.** The resting screen is quiet. Nothing blinks, counts
   or competes for attention unless the person needs to act. When in doubt,
   leave it out.
2. **One product, one design system.** A new screen looks like it was always
   there. Build on `var(--b-*)` tokens, `src/beautiful/` primitives and
   existing product words. A one-off style is a bug.
3. **Neutral cool-gray hierarchy + `1px` hairline rings.** Depth comes from
   subtle lightness steps (`--b-page` → `--b-surface` → `--b-surface-raised`)
   paired with crisp `1px` hairline rings (`0 0 0 1px var(--b-line)`), never
   heavy borders or thick black drop shadows. Dark mode pairs deeper elevation
   shadows with a `1px` top specular rim (`inset 0 1px 0 oklch(1 0 0 / 0.04)`).
4. **Restrained colour — monochrome controls, semantic accents only.** Primary
   buttons, active chips, checked switches and selected calendar days use
   `--b-ink` with `--b-on-ink` foreground, never saturated brand blue. Reserve
   `--b-brand` for focus rings, subtle brand badges, drag-over states and
   today indicators; reserve semantic tones strictly for status, alerts and
   destructive actions.
5. **Dashed structural dividers vs. solid internal dividers.** Major
   architectural seams use `1px dashed var(--b-line)`; quieter internal
   dividers use `1px solid var(--b-line-soft)`.
6. **Name it, don't explain it — in plain words.** A good label beats a
   paragraph. If a control needs a sentence of help text to be understood,
   rename or redesign it first. Say what a person knows, not what the code
   calls it: "AI", not "engine"; "cloud desktop", not "VM".
7. **Every state is designed, and everyone can use it.** Empty, loading,
   error, long text, narrow window, light and dark themes, keyboard, touch,
   screen readers, right-to-left languages and reduced motion are part of the
   design, not a follow-up.
8. **Borrow the feel, never the form.** Another product can inspire the
   finish. Don't copy its signature parts; build ours.

## 2. Where things go

The app has three places: the **sidebar** (bots and conversations), the
**chat**, and the **bot panel** (everything about one bot), plus app-wide
**Settings**. Put new things where they belong instead of adding new places.

- **No new header buttons.** The chat header shows the bot, its model and its
  screen. Anything else goes in the bot panel, a menu or the command palette.
  A button that exists only while the conversation has what it shows (its
  pinned message) is fine: it opens a menu and is gone when there is nothing
  to show.
- **No count badges and no "needs you" summaries** above the sidebar list or
  in the header. A status mark on the row it belongs to is fine.
- **Settings for one bot live in its bot panel.** App-wide settings live in
  Settings. Don't add a second home for the same setting.
- **Group new settings on their owning page with safe defaults.** Don't scatter
  standalone toggles or hidden flags. Give new capabilities automatic defaults
  that work out of the box, and place related preferences together on the
  Settings page that owns the surface (for example, Settings → Computer use).
- **Keep defaults out of the person's way.** Default behaviour stays automatic
  (Full access / `background-auto`) without unrequested prompts, nags or waits;
  a change that needs undoing gets **Undo**. Opt-in confirmation prompts chosen
  in Settings (such as foreground-action or per-action computer-control
  approvals) are allowed.
- **Bots set themselves up.** A new bot asks its questions in chat
  (`/setup`). Don't add form fields for things the bot can learn by asking.
- **Don't hide everyday features.** A thing most people use must be reachable
  in two clicks from the chat.

## 3. Colour and `oklch` tokens (Light and Dark)

Every Beautiful UI token lives under `.bui` in
[`src/beautiful/beautiful.css`](src/beautiful/beautiful.css). Never write raw
hex, `rgb()`, `rgba()`, `oklch()` literals or Tailwind palette classes
(`bg-white`, `text-black`, `text-gray-500`, `border-gray-200`) in component
styles when a `var(--b-*)` token exists. The only exception is a third-party
logo that requires its own brand plate.

### Surfaces and elevation

| Token | Light | Dark | sRGB (Light / Dark) | Usage |
|---|---|---|---|---|
| `--b-page` | `oklch(0.985 0.001 286.376)` | `oklch(0.145 0.005 264)` | `#fafafb` / `#090a0c` | App background, Electron `BrowserWindow.backgroundColor` |
| `--b-canvas` | `oklch(0.961 0.002 247.84)` | `oklch(0.185 0.006 260)` | `#f1f2f3` / `#111315` | Recessed tracks (`SegmentedControl`, neutral badges, date ranges) |
| `--b-surface` | `oklch(1 0 0)` | `oklch(0.205 0.006 260)` | `#ffffff` / `#16171a` | Cards, sidebar, inputs, resting buttons |
| `--b-surface-raised` | `oklch(1 0 0)` | `oklch(0.238 0.007 260)` | `#ffffff` / `#1d1f22` | Floating overlays (`BuiModal`, `BuiSelect`, `BuiDropdown`, `BuiDatePicker`, segment thumb) |
| `--b-inset` | `oklch(0.979 0.002 247.839)` | `oklch(0.168 0.005 262)` | — | Dialog footers, table headers, upload dropzones, disabled inputs, neutral alerts, `.bui-kbd` |
| `--b-hover` | `oklch(0.968 0.002 247.839)` | `oklch(0.258 0.007 260)` | — | Interactive row hover fill and `GlideMenu` highlight |
| `--b-hover-2` | `oklch(0.933 0.003 247.86)` | `oklch(0.308 0.008 260)` | — | Nested/secondary hover (input clear button, calendar preset hover) |

### Ink ramp (WCAG AA/AAA verified)

| Token | Light | Dark | Dark contrast on `--b-surface` | Usage |
|---|---|---|---|---|
| `--b-ink` | `oklch(0.22 0.006 258.361)` | `oklch(0.935 0.005 264)` | 14.77:1 | Primary text, headings, primary button / checked switch / selected day fill |
| `--b-ink-2` | `oklch(0.49 0.01 264.477)` | `oklch(0.735 0.009 264)` | 7.61:1 | Secondary copy, nav items, ghost buttons, descriptions, placeholders and timestamps |
| `--b-ink-3` | `oklch(0.67 0.009 264.505)` | `oklch(0.56 0.009 264)` | 3.84:1 | Carets and decorative marks |
| `--b-ink-hover` | `oklch(0.16 0.006 258)` | `oklch(0.985 0.003 264)` | — | Primary button hover fill |
| `--b-on-ink` | `oklch(1 0 0)` | `oklch(0.155 0.006 260)` | 16.12:1 on `--b-ink` | Text and icons on `--b-ink` fills (never hardcode `#fff`) |

### Hairlines, brand and semantic tokens

- **Hairlines:** `--b-line` (structural hairline), `--b-line-strong` (controls
  and floating overlays), `--b-line-soft` (quiet internal row separators).
- **Brand:** `--b-brand`, `--b-brand-ink`, `--b-brand-tint` (focus rings,
  subtle brand badges, drag-over states and today indicators). If overriding
  brand tokens on a wrapper, always define both Light and Dark values; never
  alter the core neutral ink/surface ramp casually.
- **Semantic pairs:** `--b-green` / `--b-green-tint`, `--b-orange` /
  `--b-orange-tint`, `--b-red` / `--b-red-tint`, `--b-gold` / `--b-gold-tint`,
  `--b-purple` / `--b-purple-tint`.
- **Solid destructive:** `--b-red-solid`, `--b-red-solid-hover`, `--b-on-red`
  (maintains ≥ 4.72:1 contrast in dark mode). Use destructive red for errors
  and irreversible actions only, never decoration.
- **Floating & scrims:** `--b-scrim`, `--b-scrim-soft`, `--b-tooltip-bg` /
  `--b-tooltip-fg`, `--b-toast-bg` / `--b-toast-fg`, `--b-switch-knob` /
  `--b-switch-knob-checked`.
- **Bot identity colours:** `identity-*` tokens belong strictly to individual
  bots (their avatar mark, their bubble, `.bot-button`), never general UI
  chrome.

### Dark mode architecture and invariants

`beautiful.css` activates dark tokens whenever any of the following match:

1. `<div class="bui" data-theme="dark">` (explicit on the `.bui` root).
2. `[data-theme="dark"] .bui:not([data-theme="light"])` (inherited onto `.bui`
   Portal children).
3. `.dark .bui:not([data-theme="light"])` (Tailwind `.dark` interop).
4. `data-theme="system"` under `@media (prefers-color-scheme: dark)`.

Mandatory invariants:

- **Use one `<BuiApp>` per document.** It owns the active skin and toast host.
  Apply `useBuiScope()` to each migrated surface, including portaled menus, or
  use `<BuiProvider>` for a local portal container such as Settings. Local
  providers inherit the current theme without duplicating the toast host.
- **Sync with active skins and Electron `nativeTheme`.** While legacy skins
  coexist (`data-skin`), resolve Beautiful UI's Light/Dark theme via
  `useAppBuiTheme()` / `skinToBuiTheme()` in
  [`src/beautiful/theme.ts`](src/beautiful/theme.ts). On Electron desktop
  windows, keep `BrowserWindow.backgroundColor` (`#fafafb` light / `#090a0c`
  dark) and `nativeTheme.themeSource` synchronized so cold launches never
  flash white.
- **Never write `color: #fff` or `background: #fff`** inside `.bui` or custom
  views; use `var(--b-surface)`, `var(--b-surface-raised)`, `var(--b-ink)` and
  `var(--b-on-ink)`.
- **Give every view at most one primary action** (`<BuiButton variant="primary">`).
  Hierarchy comes from `--b-ink` / `--b-ink-2` / `--b-ink-3` and spacing, not
  ad-hoc grey hexes or opacity hacks.
- **Verify Light and Dark on every change** (including Daylight and Midnight
  reference skins where legacy surfaces remain, and `pnpm check:contrast`).

## 4. Type

Beautiful UI uses **Inter** (`@fontsource-variable/inter`, falling back to
`ui-sans-serif, -apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", system-ui, sans-serif`)
with OpenType features `"cv11", "ss01"`, and **Geist Mono** /
`ui-monospace, "SF Mono", Menlo, Consolas, monospace` for code, IDs, shortcuts
and paths. Components never hardcode custom `font-family` declarations or add
extra web fonts.

| Use | Size / line height | Weight | Ink |
|---|---|---|---|
| Page or window title | 18–20px, `tracking-[-0.02em]` | 600 | `--b-ink` |
| Card, dialog or section title | 14–15px, `tracking-[-0.015em]` | 600 | `--b-ink` |
| Chat transcript prose | 15 / 22px | 400 | `--b-ink` |
| Base desktop body and setting rows | 13–13.5px / 1.5 | 400 (row names 500) | `--b-ink` or `--b-ink-2` |
| Speaker names in transcripts | 13px | 600 | bot colour, else `--b-ink-2` |
| Control labels and buttons | 12.5px (`sm`: 12px) | 500 | set by `.bui-btn` / field label |
| Monospace code, IDs and paths | 12px | 400 | `--b-ink` or `--b-ink-2` |
| Meta, hints, badges, keycaps (`.bui-kbd`) | 11.5–12px (11px floor) | 400 (group labels/headers 500–600) | `--b-ink-2` or `--b-ink-3` |

Rules:

- **Buttons size their own labels.** `BuiButton` / `.bui-btn` variants set size
  and weight; don't layer text-size utilities onto them.
- **Stick to the scale.** No 16px or 18px body copy, and no text under `11px`.
- **Three weights only:** `400` for prose, `500` for control labels and row
  names, `600` for titles, table headers and speaker names. Never `700`.
- **Sentence case everywhere.** Page titles, section headings, buttons, menu
  items and badges use sentence case — never ALL CAPS and never Title Case.
- **One line for titles and interactive rows.** Truncate with `truncate` and
  keep the full text reachable (`title` or opened detail). Let body copy wrap.
- **Tabular numerals (`tabular-nums`)** on every number that aligns or updates
  in place: counts, dates, sizes, timers, usage, spending and pagination.

## 5. Shape, borders and elevation

### Radius scale

Use Beautiful UI's radius tokens — never arbitrary pixel values like
`rounded-[10px]` or `rounded-[14px]`:

| Element | Radius | Token / rule |
|---|---|---|
| Badges, chips, kbd keycaps, small menu rows | `6px` | `--b-r-chip` |
| Buttons, inputs, selects, nav rows, segments | `8px` | `--b-r-control` |
| Cards, alerts, dropdown menus, popovers, calendars | `10px` | `--b-r-card` |
| Floating windows, modals, sheets | `14px` | `--b-r-window` |
| Pills, switches, icon-only circular buttons, avatars | `999px` | `999px` / `rounded-full` |

A nested shape is always smaller than its container (`--b-r-control` inside
`--b-r-card`, `--b-r-card` inside `--b-r-window`).

### Dividers and hairline elevation

- **`1px dashed var(--b-line)`** marks major architectural boundaries: sticky
  topbar bottom, sidebar edge, `BuiCard` header bottom, `BuiModal` header
  bottom and calendar footer top (`.bui-divider-dashed`).
- **`1px solid var(--b-line-soft)`** marks quieter internal boundaries: setting
  rows inside a group, table rows, dialog footers and search separators inside
  popups (`.bui-divider`).
- **Group with space before lines.** Never draw a divider directly under a
  standalone section heading, and **never nest cards inside cards** (use
  spacing and a group label instead).
- **Use Beautiful UI shadow tokens, never raw `shadow-md`/`shadow-xl`:**
  - Resting surfaces & controls: `--b-shadow-hairline`, `--b-shadow-btn`,
    `--b-shadow-primary`, `--b-shadow-input`, `--b-shadow-card`.
  - Floating overlays: `--b-shadow-raised` (menus, popovers, segment thumb) and
    `--b-shadow-overlay` (modals, floating windows). Never rely on dark drop
    shadows without a `1px` ring in dark mode.
- **Rich content in a chat reply stays in one bubble:** tables, code blocks and
  quotes use a `1px` hairline and faint inset tint rather than heavy nested
  cards.
- **Scrims** (`--b-scrim` / `--b-scrim-soft`) dim the background behind modal
  dialogs only; nothing else dims the app.

### Z-index ladder

| Layer | `z-index` | Elements |
|---|---:|---|
| Sticky topbar / titlebar | `30` | `.bui-titlebar`, sticky pane headers |
| Modal & drawer backdrop | `1500` | `.bui-backdrop`, `.bui-drawer-backdrop` |
| Hover popover | `1600` | `.bui-popover-card` |
| Floating menus & calendar | `2000` | `.bui-menu-popup`, `.bui-calendar-popup` (safe above modals) |
| Toast notifications | `2050` | `.bui-toast-host` |
| Tooltip | `2100` | `.bui-tooltip-bubble` |

## 6. Space, desktop shell and Electron chrome

- **Single-viewport desktop rhythm.** Lock the outer desktop shell to
  `height: 100dvh; overflow: hidden` and scroll only inside designated
  `.bui-scroll` containers (`min-height: 0`, 7px rounded thumb, transparent
  track). Never create competing nested page + card scrollbars.
- **Standard heights:**
  - Sticky topbar: `50–52px`; Electron frameless `.bui-titlebar`: `38px`.
  - Sidebar: `224px` expanded / `60px` collapsed (`grid-template-columns`
    transition `220ms var(--b-ease)`).
  - Controls: text inputs `34px`; buttons, selects and segmented controls
    `32px` (`sm`: `28px`, `xs`: `24px`); nav rows `34px`. On touch screens, hit
    targets grow to `40–44px` via `touch:`.
- **4px spacing grid & stack helpers.** Use Tailwind's 4px scale alongside
  `.bui-stack` (`gap: 14px`), `.bui-stack-lg` and `.bui-row`. Keep one
  consistent horizontal inset per surface and a fixed leading icon gutter so
  labels align whether or not a row has an icon. Put counts, shortcuts and
  chevrons at the trailing end of the row.
- **Use logical properties for RTL.** Write `ms-`, `me-`, `ps-`, `pe-`,
  `start-`, `end-` and `inset-inline-*`, never physical `ml-` or `left-`, so
  right-to-left layouts mirror cleanly. Flip directional chevrons/arrows with
  `rtl:-scale-x-100`.
- **Electron frameless chrome:**
  - Reserve platform traffic-light / caption safe insets (`darwin`: left
    `78px`, right `12px`; `win32`/`linux`: left `12px`, right `142px`, height
    `38px`).
  - Mark custom interactive widgets inside `.bui-titlebar` with `.bui-no-drag`.
  - Apply `.bui-window-blurred` when the desktop window loses OS focus so
    chrome dims subtly like native macOS/Windows windows.
  - Keep `user-select: none` on UI chrome (buttons, tabs, nav, titlebar) and
    `user-select: text` on messages, logs, tables and detail values.
- **Design for `1440×900` and verify narrow + `125%` DPI scaling.** Pair flex
  children with `min-w-0` so nothing clips or overflows horizontally at the
  minimum supported window width.

## 7. Icons

- **Use `lucide-react` (and the thin wrappers in [`src/beautiful/icons.tsx`](src/beautiful/icons.tsx)).**
  No emoji as icons, no icon fonts, and no hand-drawn SVGs for concepts Lucide
  already covers. Product marks (the Maus, third-party logos) are the only
  exception.
- **Sizes and stroke:** `16px` in navigation, rows and toolbars; `14px` next to
  `12–13px` text; `1.75` stroke weight.
- **Icons are bare.** Never place icons inside tinted square or circular
  plates; a bot's avatar is the only mark that gets a coloured plate.
- **Accessibility:** decorative icons carry `aria-hidden="true"`. Icon-only
  buttons (`<BuiButton icon={...} aria-label="..." />`, which auto-applies
  circular `.bui-btn-icon`) require an `aria-label`, plus a `title` when the
  action isn't self-evident.
- **One icon, one meaning.** Don't reuse an established icon for a different
  concept elsewhere in the app.

## 8. Components and recipes (`src/beautiful/`)

Reuse `src/beautiful/` primitives and shared wrappers instead of styling custom
controls. If a primitive is genuinely needed across multiple views, add it once
to `src/beautiful/` and reuse it everywhere.

| You need | Use |
|---|---|
| Theme scope, portals & toast host | `BuiApp` at the root, `useBuiScope` on surfaces and portal roots, `BuiProvider` for a local portal container |
| Class merging | `cn()` from `src/lib/cn.ts` |
| Buttons | `BuiButton` (`variant="default" \| "primary" \| "ghost" \| "text" \| "link"`, `danger`, `size="md" \| "sm" \| "xs"`, `icon`, `loading`) |
| Icon actions | `BuiIconButton` with a localized `label` for the accessible name and keyboard or hover tooltip |
| Toggle switch | `BuiSwitch` (`role="switch"`, `aria-checked`), or `Switch` from `src/components/SettingsPrimitives.tsx` |
| Segmented tabs / pill switcher | `SegmentedControl` (`roleMode="group" \| "tabs" \| "buttons"`, GPU `translate3d` sliding thumb, RTL-aware arrow keys) |
| Hover-gliding nav list | `GlideMenu` wrapping items marked with `data-glide-row`. Use `rowSelector` and `activeId` for listboxes with virtual focus. The track handles scrolling and RTL offsets. |
| Text inputs | `BuiInput` (`prefix`, `allowClear`) and `BuiTextArea` (`.bui-scroll`, `showWordLimit`) |
| Choice controls | `BuiCheckbox`, `BuiRadio`, `BuiChip` for independent filters, `SegmentedControl` for a single selection |
| Labeled fields | `BuiField` with `hint` and `error`, `BuiSearch` with clear, `BuiSecretInput` with reveal |
| List and choice rows | `BuiListRow`, `BuiChoiceRow` in a labeled radio or checkbox group |
| Loading and quota | `BuiSkeleton`, `BuiProgress` with a localized label and an optional value for indeterminate progress |
| Dropdown select | `BuiSelect` and `BuiMultiSelect` (portal popup, viewport flip, `showSearch`, keyboard nav). The `Select` adapter uses a hidden native field for form submission, reset and change events. |
| Date picker | `BuiDatePicker` (`YYYY-MM-DD`, zero external date deps, localized calendar popup) |
| File upload | `BuiFileUpload` (keyboard-accessible drag-and-drop dropzone + file list) |
| Cards, alerts, badges, empty states | `BuiCard`, `BuiAlert`, `BuiBadge`, `BuiEmpty`, `BuiResult` (`src/beautiful/display.tsx`) |
| Smooth expand / collapse | `BuiCollapse` and `BuiDisclosure` (CSS Grid `0fr` ↔ `1fr` + `inert` when closed) |
| Modal dialogs & confirmations | `BuiModal` (portal, focus trap, `Escape`, `returnFocusRef`, enter/exit presence); `ConfirmDialog` for destructive/modal confirmations |
| Action menus | `BuiDropdown` with `.bui-menu-item` / `.bui-menu-item-danger` |
| Hints and previews | `BuiTooltip` at the root reads `data-bui-hint` on hover and focus. Use `data-hint-truncated` for clipped text, `BuiHoverPopover` for rich content. |
| Toast feedback | `buiToast.success(...)` / `buiToast.error(...)` |
| Floating & presence hooks | `usePresence(open, durationMs)` and `useFloatingPosition(anchorRef, open, opts)` |
| Grouped setting rows | `SettingsGroup`, `SettingRow`, `SettingsDisclosureRow` (`src/components/SettingsPrimitives.tsx`) |
| Keyboard shortcut hint | `.bui-kbd` / `ShortcutHint` |
| Copy to clipboard | `copyText` from `src/lib/copy-text.ts` |

Use the existing Beautiful UI primitives first. A product component can
compose them to preserve a form contract, access rules or geometry. Keep
specialized pointer targets for free-form dragging, screen input and image
hotspots. Avoid duplicating menu motion, focus handling, control skins or
popover placement inside a feature.

### Surface boundaries

- For an adjacent or overlay panel use `RightSidePanel` and
  `RightSidePanelHeader`. Keep chat interactive while the panel is beside it.
  A modal sheet uses `BuiDrawer` and restores the opener when dismissed.
- For a full page use `ToolPage`, `ToolPageHeader` and `ToolPageActions` from
  `ToolPageShell`. Keep native window drag regions clear of the actions. The
  body owns its scroll position.
- For dialogs use `BuiModal` with `layout="confirm"`, `"form"`, `"directory"`
  or `"preview"`. Keep actions outside the scrolling body. For keyboard shortcuts,
  attachment previews and other dialogs that require the browser top layer,
  pass `topLayer` to `BuiModal`. Nested popups render inside that dialog.
- `Layer` and `ModalPresence` provide portal placement and exit behavior for
  existing call sites. Keep the theme on the visible surface. Existing
  Settings class exports retain fallbacks for callers outside a scope.
  New controls use the components above.
- [Legacy screen inventory](src/beautiful/legacy-screens.json) records the
  named screens still using legacy palette classes, browser prompts or visible
  native selects. Remove an entry when its screen is migrated. Use Beautiful UI
  for new screens. Review nested components as well as the screen file.
- Run `pnpm exec vitest run src/beautiful src/components/inbox` when changing
  these boundaries. Check a menu and a select inside a dialog with a panel
  open. Escape closes one level at a time, composition keeps focus, and
  closed surfaces leave the tab order.

### Standard composition recipes

- **Data table:** wrap in `<BuiCard bodyStyle={{ padding: 0 }}>` with an inner
  `.bui-scroll` container. Header (`th`): `height: 36px`, `background: var(--b-inset)`,
  `color: var(--b-ink-3)`, `11.5px` weight `600` (sentence case),
  `border-bottom: 1px solid var(--b-line)`. Body rows (`tr`):
  `border-bottom: 1px solid var(--b-line-soft)`, `hover` `var(--b-hover)`
  (`120ms ease`), numeric cells `tabular-nums`.
- **Form field group:** stack fields with `.bui-stack` (`gap: 14px`), each field
  a flex column (`gap: 6px`) with a `12.5px` weight `500` `var(--b-ink)` label,
  `.bui-subtle` (`12px`) helper text, and inline `12px` `var(--b-red)` error
  copy paired with a `--b-red` / `--b-red-tint` focus ring.
- **Desktop workspace shell:** `height: 100dvh; overflow: hidden; background: var(--b-page)`
  grid with a `var(--b-surface)` sidebar (`border-inline-end: 1px dashed var(--b-line)` +
  `<GlideMenu>`), a sticky frosted topbar (`height: 52px`,
  `border-bottom: 1px dashed var(--b-line)`,
  `background: color-mix(in srgb, var(--b-page) 90%, transparent)`,
  `backdrop-filter: blur(12px)`), and a `.bui-scroll` `<main>` region.

## 9. Motion

Motion explains spatial transitions and tactile response. It never decorates.
State changes should preserve continuity: the acted-on element morphs or moves
into its next state rather than vanishing and teleporting elsewhere.

### Curves and pacing

- **Desktop / Web ceiling:** `--b-ease: cubic-bezier(0.23, 1, 0.32, 1)` for
  controls and disclosures, and `cubic-bezier(0.32, 0.72, 0, 1)` for spatial
  container transitions (side panels, lightboxes, view pushes), keeping a
  **`300ms` ceiling** across desktop app UI (only first-run onboarding may run
  longer; keyboard-triggered transitions stay at the faster end).
- **Touch / mobile Web and iOS pacing:** full-screen media and drawer spatial
  transitions run `300–400ms` (or iOS 18+ native `.zoom` springs); inline
  controls, menus and panels stay within `120–240ms` (`MausMotion.press` /
  `message` / `menu` / `panel` in
  [`apps/ios/MausBot/Design/MausMotion.swift`](apps/ios/MausBot/Design/MausMotion.swift)).
- **Hover transitions are `120ms`** on background, border/ring and opacity
  only; never animate arbitrary box-model layout properties or shift layout on
  hover.

### Compositor-only continuity and shared elements

- **Never animate layout-reflow properties on sibling-affecting containers.**
  Do not transition `width`, `height`, `top`, `left` or `margin` on side panels,
  drawers or list items (which reflows adjacent chat transcripts and wraps inner
  text every frame). Keep container width stable and animate GPU-composited
  `transform` (`translate3d` / `translate` / `scale`) and `opacity` only, with
  exit unmount timers matching CSS exit duration (e.g. `SIDE_PANEL_EXIT_MS`).
- **Use platform shared-element and FLIP primitives (zero extra dependencies):**
  - **Web / Electron:** use FLIP (measure First/Last rects, invert and play on
    `transform`, e.g. chat image thumbnail ↔ `AttachmentPreviewDialog` and
    `InboxPanel` row reflow) or the View Transitions API with a plain state
    update fallback when unsupported.
  - **iOS 18+:** use `matchedTransitionSource` + `navigationTransition(.zoom)`
    via `SheetOrigin` / `zoomSource` / `zoomSheet` for source-to-sheet
    transitions (home footer pills, chat header controls, `UsageMeter` →
    `ContextView`, attachments, expanded composer) and `matchedGeometryEffect`
    for in-view morphs. Keep a stable `.zoom` modifier branch while a cover is
    presented; sync the return `sourceID` when paging galleries so closing
    returns to the currently viewed item (falling back cleanly to an unmatched
    ID when offscreen or in another message).
- **Tactile press & GPU glide:** buttons press to `scale(0.965)` and nav rows
  to `scale(0.985)`. Active thumbs (`SegmentedControl`) and hover highlights
  (`GlideMenu`) move via GPU-composited `transform: translate3d(...)`.
- **Smooth appear/disappear, directional navigation and expand/collapse:**
  - Overlays, modals, dropdowns and toasts mount/unmount through `usePresence`
    (`150–220ms`), expanding from the triggering corner or fading/scaling from
    ~`0.96` — **nothing scales in from zero**. Menu items may stagger lightly
    by `20–25ms` on opacity only (capped at the first ~6 items) without moving
    click hitboxes.
  - Inline conditional sections, search bars (`ChatFindBar`) and disclosures
    expand/collapse via `<BuiCollapse>` on Web (`grid-template-rows: 0fr` ↔
    `1fr` with `inert` when closed) and `WorkDisclosure` on iOS — never abrupt
    boolean mount/unmount jumps.
  - List ↔ detail pushes (`InboxPanel` ↔ `InboxReading`, narrow `SettingsWindow`)
    and segmented tab content (`InboxView`, `ConnectionsView`, `MemoryView`)
    slide along the logical direction (RTL-aware) rather than hard-cutting.
- **Anti-ghosting & opaque surfaces:** fade outgoing-only content early
  (`25–35%` of travel) and bring incoming-only content in after `45–55%` so old
  and new copy never overlap. Keep expanding panels opaque and maintain
  concentric nested radii.

### Gestures, interruption and static exemptions

- **1:1 gesture tracking and velocity hand-off:** interactive drags (mobile
  sidebar drawer, image pull-down) follow pointer/finger movement `1:1`, scale
  dragged media smoothly toward `0.82` with synced backdrop dimming, inherit
  release velocity and settle toward the nearer state. On iOS 18+, avoid
  stacking a custom pull-down gesture on top of an active native `.zoom` cover
  transition.
- **Instant mid-flight interruption:** never lock input while a transition plays.
  Triggering close, reopen, swipe or navigation mid-flight cancels or reverses
  smoothly from the current frame.
- **Static exemptions:** window resizing, manual panel drag-resizing and
  responsive breakpoint switches are not state transitions — disable motion
  during resize.
- **No infinite loops** except a genuinely active task/loading spinner
  (`IconLoader`) or active work indicator.

### Reduced motion

- **Remove movement, keep calm `~150ms` opacity continuity.** Gate every
  transform, displacement, scale, shimmer and continuous animation on
  `@media (prefers-reduced-motion: reduce)`, `:root[data-reduced-motion="true"]`
  (Web) and `@Environment(\.accessibilityReduceMotion)` (iOS).
- When reduced motion is active, eliminate all translation and scale while
  preserving a gentle `~150ms` opacity fade on overlays, panels and view
  switches (`MausMotion.reducedFade` on iOS; `bui-fade-in`/`bui-fade-out` at
  `150ms` on Web). Streaming word-by-word reveals, decorative shimmers and
  deterministic test DOM remain instant.

## 10. Words

The words are part of the design. Write the way a calm, competent colleague
talks.

- **Sentence case, short sentences, no exclamation marks.** No marketing
  excitement inside the app.
- **Buttons say what they do:** "Save", "Connect Gmail", "Delete bot". Not
  "OK", "Submit" or "Yes".
- **Errors say what happened and what to do next:** "Couldn't reach Gmail.
  Check that you're online and try again." Never blame the person, never show
  a raw error code without a sentence before it.
- **Name controls exactly as they're labelled.** If copy says "open
  Automations", the button reads "Automations" (a test checks this).
- **Use the product's words.** "MausBot Cloud" or "the Cloud", "cloud
  desktop", "This computer", "AI", "Organization". The vocabulary tests list
  the retired ones and the internal words to avoid.
- **Show values, not explanations.** "Theme · Midnight" beats a sentence about
  themes. "Your name · Not set yet" beats an empty field with grey text.
- **Empty states are one line and one action** (`BuiEmpty` or a compact inline
  row). Say what goes here and how to add the first one. No paragraphs, no
  decorative illustrations.
- **Never promise.** No "coming soon" and no teasers for unbuilt features.
- **Use "…" (one character)** for work in progress ("Saving…") and for a
  command that asks for more before acting ("Rename…").
- **Every string goes through `t("…")`** with its English in
  [`src/locales/en.json`](src/locales/en.json). Changing the English of an
  existing key makes its translations stale; follow
  [`docs/localization.md`](docs/localization.md). Placeholders are never
  labels: every field has a visible label or a clear `aria-label`.

## 11. States

Before a UI change is done, it handles each of these:

- **Default, hover, focus-visible, pressed, disabled.** `src/beautiful/`
  primitives style disabled states and suppress hover/press automatically; a
  custom row uses `disabled:opacity-50` and drops its hover fill. Explain why
  a control is disabled when the reason isn't obvious.
- **Loading.** Keep layout dimensions steady and reserve space. Show a spinner
  only when work takes over `300ms`; no skeletons for things that load in under
  a second.
- **Empty.** See [section 10](#10-words).
- **Error.** Inline (`BuiAlert` or field-level `--b-red` message), next to what
  failed, with a clear way to retry.
- **Long and odd content.** A 60-character name, a 2,000-row table, an emoji,
  Arabic or Hebrew RTL text, missing avatar.
- **Narrow window, `125%` DPI scaling, touch screen, Light and Dark themes.**

## 12. Accessibility

- **Visible keyboard focus.** Interactive controls inside `.bui` show a crisp
  `--b-brand` / `--b-brand-tint` focus-visible ring (`3:1` minimum edge
  contrast) and honour `forced-colors` system highlights.
- **Everything works from the keyboard.** Menus, selects and segmented controls
  support Arrow keys (RTL-aware on horizontal groups), Home/End, Enter/Space
  and Escape. `Tab` never lands inside collapsed or hidden regions (`inert` /
  `hidden`).
- **Hover-only actions also appear on touch and keyboard focus.** Pair any
  `group-hover:opacity-100` reveal with a `touch:` rule and `focus-visible` /
  `focus-within`. `src/components/touch-actions.test.ts` enforces this.
- **Disclosures and collapses** trigger from a `<button>` with `aria-expanded`
  and `aria-controls`, paired with `BuiCollapse` (`inert` when closed) or the
  `hidden` attribute.
- **Modals trap focus and restore it** (`BuiModal` / `ConfirmDialog` via
  `returnFocusRef` and opener tracking). Destructive confirmations mark Cancel
  with `data-autofocus` so a stray `Enter` never confirms deletion.
- **Semantic ARIA roles:** `role="switch"` + `aria-checked` for switches,
  `aria-pressed` for toggle chips, `role="radiogroup"` / `role="tablist"` on
  `SegmentedControl`, and `role="alert"` / `role="status"` (`aria-live="polite"`)
  on dynamic feedback (`BuiAlert`, `BuiToastHost`).
- **Contrast:** body text clears `4.5:1` and control edges/focus rings clear
  `3:1` in both Light and Dark themes (and across remaining skins).
- **Chat text and free-text inputs use `dir="auto"`** so mixed-direction prose
  reads naturally.

## 13. What the checks enforce

| Check | Rule |
|---|---|
| `src/beautiful/theme.test.ts`, `collapse.dom.test.ts`, `segmented.dom.test.ts` | Beautiful UI Light/Dark theme resolution, collapse `inert` lifecycle, segmented keyboard & RTL semantics |
| `src/components/settings/closed-scale.test.ts` | Closed typography, radius and spacing scale across Settings & Beautiful UI surfaces |
| `pnpm check:contrast` & `src/lib/skins.test.ts` | Text and control contrast ≥ 4.5:1 / 3:1; skin token completeness while legacy skins coexist |
| `src/components/Select.guard.test.ts` | No native `<select>` elements |
| `src/components/touch-actions.test.ts` | Hover-revealed actions include touch and keyboard-focus fallbacks |
| `src/components/chat-dir-auto.test.ts` | Chat inputs carry `dir="auto"` |
| `src/lib/copy-text.guard.test.ts` | Clipboard writes go through `copyText` |
| `src/locales/vocabulary.test.ts`, `everyday-words.test.ts`, `words.test.ts`, `welcome-words.test.ts`, `settings-words.test.ts` | Product vocabulary, sentence case, no internal or retired terms |
| `pnpm i18n:check` | Locale structure, placeholders and stale-translation hashes across 16 languages |
| `scripts/testing/file-size-ratchet.test.ts` | No file grows past its line limit |

## 14. Before you open a UI pull request

- [ ] Follows sections 1–12, or updates `DESIGN.md` in the same PR and explains why.
- [ ] Built with Beautiful UI tokens (`var(--b-*)`), radius scale, type scale and `src/beautiful/` primitives inside a Beautiful UI scope — zero hardcoded `#fff` / `#000` / light-only `rgba()` or Tailwind gray surface classes.
- [ ] Verified in **both Light and Dark** modes (and Daylight + Midnight where legacy surfaces interact), at `1440×900`, narrow window width, and `125%` zoom.
- [ ] Every state in [section 11](#11-states) handled, with compositor-only continuity motion (`BuiCollapse` / `usePresence` / FLIP on Web; `SheetOrigin` `.zoom` / `WorkDisclosure` / `MausMotion` on iOS), mid-flight interruption verified, and reduced-motion `~150ms` fade fallbacks.
- [ ] Operable with the keyboard alone (`Escape`, `Tab` trap, arrow navigation, visible focus, RTL logical properties).
- [ ] Every user-facing string goes through `t()`; `pnpm i18n:check` and `pnpm lint` pass.
- [ ] Before/after screenshots in both Light and Dark themes (plus a short recording for motion changes), using test fixture data — never real accounts, names or conversations.
