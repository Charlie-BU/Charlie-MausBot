// From cua-driver 0.41.3 `describe` schemas, keeping only arguments that observe or operate the screen: nothing that names
// a path, command line, port or system prompt. Unlisted tools and arguments are refused, so a newer driver lends nothing new.
// 0.41 addresses elements by element_token only and keys its agent cursor by session; set_agent_cursor_style is gone.
const ID = { type: "string", max: 200 };
const LABEL = { type: "string", max: 1000 };
const TEXT = { type: "string", max: 20_000 };
const INTEGER = { type: "integer" };
const NUMBER = { type: "number" };
const BOOLEAN = { type: "boolean" };
const KEYS = { type: "strings", max: 20 };
const oneOf = (...values) => ({ type: "enum", values });
const DELIVERY = oneOf("background", "foreground");
const SCOPE = oneOf("window", "desktop");
const BUTTON = oneOf("left", "right", "middle");
const INPUT_ROUTE = oneOf("trusted", "dom_event");
/** Web addresses only: never a file path or a custom scheme that starts a program. */
const WEB_URLS = { type: "urls", max: 10, schemes: ["http:", "https:"] };
const PAGE_URL = { type: "url", schemes: ["http:", "https:", "about:"] };

const at = { x: NUMBER, y: NUMBER };
const target = { pid: INTEGER, window_id: INTEGER, session: ID };
const element = { element_token: ID };
const tab = { target_id: ID, tab_id: ID, session: ID };

export const LENT_SCREEN_ARGUMENTS = Object.freeze({
  bring_to_front: { pid: INTEGER, window_id: INTEGER },
  click: { ...target, ...element, ...at, action: oneOf("press", "show_menu", "pick", "confirm", "cancel", "open"), button: BUTTON, count: INTEGER, delivery_mode: DELIVERY, from_zoom: BOOLEAN, modifier: KEYS, scope: SCOPE },
  double_click: { ...target, ...element, ...at, delivery_mode: DELIVERY },
  right_click: { ...target, ...element, ...at, delivery_mode: DELIVERY, modifier: KEYS },
  drag: { ...target, button: BUTTON, delivery_mode: DELIVERY, duration_ms: INTEGER, from_x: NUMBER, from_y: NUMBER, from_zoom: BOOLEAN, modifier: KEYS, scope: SCOPE, steps: INTEGER, to_x: NUMBER, to_y: NUMBER },
  scroll: { ...target, ...element, ...at, amount: INTEGER, by: oneOf("line", "page"), delivery_mode: DELIVERY, direction: oneOf("up", "down", "left", "right"), scope: SCOPE },
  move_cursor: { ...at, cursor_id: ID, scope: SCOPE, session: ID },
  hotkey: { ...target, ...at, delivery_mode: DELIVERY, keys: KEYS, scope: SCOPE },
  press_key: { ...target, ...element, ...at, delivery_mode: DELIVERY, key: ID, modifiers: KEYS, scope: SCOPE },
  type_text: { ...target, ...element, ...at, delay_ms: INTEGER, delivery_mode: DELIVERY, scope: SCOPE, text: TEXT },
  set_value: { ...target, ...element, value: TEXT },
  launch_app: { bundle_id: ID, name: ID, creates_new_application_instance: BOOLEAN, urls: WEB_URLS },
  list_apps: {},
  list_windows: { app: ID, on_screen_only: BOOLEAN, pid: INTEGER },
  get_window_state: { ...target, capture_mode: oneOf("ax", "vision"), include_screenshot: BOOLEAN, max_depth: INTEGER, max_elements: INTEGER, query: LABEL, screenshot_format: oneOf("png", "jpeg"), screenshot_quality: INTEGER, since: ID },
  get_accessibility_tree: {},
  get_desktop_state: { session: ID },
  get_screen_size: { session: ID },
  get_cursor_position: { session: ID },
  zoom: { pid: INTEGER, window_id: INTEGER, x1: NUMBER, y1: NUMBER, x2: NUMBER, y2: NUMBER },
  start_session: { session: ID, capture_scope: oneOf("auto", "window", "desktop") },
  end_session: { session: ID },
  get_session_state: { session: ID },
  escalate_session: { session: ID, reason: oneOf("ax_tree_pixel_mismatch", "background_delivery_failed", "foreground_ineffective", "no_window_target", "other"), detail: LABEL },
  get_agent_cursor_state: { session: ID },
  set_agent_cursor_enabled: { session: ID, enabled: BOOLEAN },
  set_agent_cursor_motion: {
    session: ID, arc_flow: NUMBER, arc_size: NUMBER, dwell_after_click_ms: NUMBER, end_handle: NUMBER,
    glide_duration_ms: NUMBER, idle_hide_ms: NUMBER, spring: NUMBER, start_handle: NUMBER, turn_radius: NUMBER,
  },
  browser_click: { ...tab, ...at, input_route: INPUT_ROUTE, ref: ID },
  browser_type: { ...tab, mode: oneOf("insert_text", "keystrokes"), ref: ID, text: TEXT },
  browser_navigate: { ...tab, url: PAGE_URL },
  browser_pointer: { ...tab, ...at, action: oneOf("hover", "right_click", "double_click", "scroll", "drag"), delta_x: NUMBER, delta_y: NUMBER, destination_ref: ID, input_route: INPUT_ROUTE, ref: ID, to_x: NUMBER, to_y: NUMBER },
  browser_dialog: { ...tab, action: oneOf("inspect", "accept", "dismiss"), delivery_mode: DELIVERY, dialog_id: ID, prompt_text: TEXT },
  get_browser_state: { ...target, ...tab, continuation: LABEL, include_screenshot: BOOLEAN, query: LABEL, scope_ref: ID, snapshot_format: oneOf("dom_refs_v1", "semantic_v2") },
});

const OBSERVE_AFTER = Object.freeze({ observe_after: BOOLEAN });
/** Arguments a lent screen accepts beyond cua-driver's own; the desktop resolves them itself and never forwards them to the driver. */
export const LENT_SCREEN_EXTRAS = Object.freeze({
  get_window_state: Object.freeze({ app: ID, window: LABEL }),
  click: OBSERVE_AFTER,
  double_click: OBSERVE_AFTER,
  right_click: OBSERVE_AFTER,
  type_text: OBSERVE_AFTER,
  set_value: OBSERVE_AFTER,
  press_key: OBSERVE_AFTER,
  hotkey: OBSERVE_AFTER,
  scroll: OBSERVE_AFTER,
});

export const LENT_SCREEN_TOOLS = Object.freeze(new Set(Object.keys(LENT_SCREEN_ARGUMENTS)));

// cua-driver 0.45.4 defaults to a >=600 ms steady glide when glide_duration_ms is 0; 240 ms fixes it for the transport's session.
export const AGENT_CURSOR_MOTION = Object.freeze({ glide_duration_ms: 240 });

/** True for cua-driver 0.45.0 or newer, which supports screenshot_format/quality and observe_after defaults. */
export function supportsDriverFeatures045(version) {
  const parts = /^(\d+)\.(\d+)\.(\d+)/u.exec(typeof version === "string" ? version : "")?.slice(1).map(Number);
  if (!parts) return false;
  return parts[0] > 0 || parts[1] >= 45;
}

const webAddress = (value, schemes) => {
  if (typeof value !== "string" || value.length > 2048) return false;
  try { return schemes.includes(new URL(value).protocol); } catch { return false; }
};

function acceptable(spec, value) {
  switch (spec.type) {
    case "string": return typeof value === "string" && value.length <= spec.max;
    case "integer": return Number.isSafeInteger(value);
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "boolean": return typeof value === "boolean";
    case "enum": return spec.values.includes(value);
    case "strings": return Array.isArray(value) && value.length <= spec.max && value.every(entry => typeof entry === "string" && entry.length <= 100);
    case "url": return webAddress(value, spec.schemes);
    case "urls": return Array.isArray(value) && value.length <= spec.max && value.every(entry => webAddress(entry, spec.schemes));
    default: return false;
  }
}

/** A fresh plain object: nothing outside the allow-list, nothing inherited through a prototype. */
export function lentScreenArguments(name, input) {
  const allowed = Object.hasOwn(LENT_SCREEN_ARGUMENTS, name) ? LENT_SCREEN_ARGUMENTS[name] : null;
  if (!allowed) return { error: `${String(name).slice(0, 100)} is not part of lent apps and screen` };
  const given = input ?? {};
  if (typeof given !== "object" || Array.isArray(given)) return { error: "Tool arguments must be an object" };
  const forwarded = {};
  for (const key of Object.keys(given)) {
    if (!Object.hasOwn(allowed, key)) return { error: `${name}: ${key.slice(0, 100)} is not allowed on a lent screen` };
    if (!acceptable(allowed[key], given[key])) return { error: `${name}: ${key} has a value a lent screen does not accept` };
    forwarded[key] = given[key];
  }
  return { arguments: forwarded };
}

/** Validates a lent screen call, splitting desktop-handled extras from driver arguments. */
export function lentScreenCall(name, input) {
  const allowed = Object.hasOwn(LENT_SCREEN_ARGUMENTS, name) ? LENT_SCREEN_ARGUMENTS[name] : null;
  if (!allowed) return { error: `${String(name).slice(0, 100)} is not part of lent apps and screen` };
  const given = input ?? {};
  if (typeof given !== "object" || Array.isArray(given)) return { error: "Tool arguments must be an object" };
  const extraSpecs = Object.hasOwn(LENT_SCREEN_EXTRAS, name) ? LENT_SCREEN_EXTRAS[name] : null;
  const extras = {};
  const base = Object.create(null);
  for (const key of Object.keys(given)) {
    if (extraSpecs && Object.hasOwn(extraSpecs, key)) {
      if (!acceptable(extraSpecs[key], given[key])) return { error: `${name}: ${key} has a value a lent screen does not accept` };
      extras[key] = given[key];
    } else {
      base[key] = given[key];
    }
  }
  const checked = lentScreenArguments(name, base);
  if (checked.error) return checked;
  if (name === "get_window_state") {
    if (extras.app !== undefined && !extras.app.trim()) return { error: "get_window_state: app must not be empty" };
    if (extras.window !== undefined && !extras.window.trim()) return { error: "get_window_state: window must not be empty" };
    if (extras.window !== undefined && extras.app === undefined) return { error: "get_window_state: window requires app" };
    if (extras.app !== undefined && (checked.arguments.pid !== undefined || checked.arguments.window_id !== undefined)) {
      return { error: "get_window_state: pass either app or pid and window_id, not both" };
    }
  }
  if (extras.observe_after === true && (checked.arguments.pid === undefined || checked.arguments.window_id === undefined)) {
    return { error: "observe_after needs pid and window_id" };
  }
  return { arguments: checked.arguments, extras };
}

const UNLISTED = new Set([
  "start_session", "end_session", "get_session_state", "escalate_session",
  "get_agent_cursor_state", "set_agent_cursor_enabled", "set_agent_cursor_motion",
  "browser_click", "browser_type", "browser_navigate", "browser_pointer", "browser_dialog", "get_browser_state",
]);

const UNAVAILABLE_HINT = /\b(?:run_steps|run_script|get_guide)\b/;

function stripUnavailableHints(description) {
  if (typeof description !== "string" || !UNAVAILABLE_HINT.test(description)) return description;
  const kept = [];
  for (const line of description.split(/\r?\n/)) {
    if (!line.trim()) { kept.push(""); continue; }
    const next = line.split(/(?<=\.)[ \t]+/).filter(sentence => !UNAVAILABLE_HINT.test(sentence)).join(" ").trim();
    if (next) kept.push(next);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const hasSchemaProperty = (tools, toolName, prop) => {
  const props = tools.find(tool => tool?.name === toolName)?.inputSchema?.properties;
  return Boolean(props && typeof props === "object" && Object.hasOwn(props, prop));
};

export function lentScreenToolListing(tools) {
  if (!Array.isArray(tools)) return [];
  const supportsAppLookup = hasSchemaProperty(tools, "list_windows", "app");
  const supportsSince = hasSchemaProperty(tools, "get_window_state", "since");
  return tools.filter(tool => typeof tool?.name === "string" && LENT_SCREEN_TOOLS.has(tool.name) && !UNLISTED.has(tool.name)).map(tool => {
    const allowed = LENT_SCREEN_ARGUMENTS[tool.name];
    const schema = tool.inputSchema && typeof tool.inputSchema === "object" ? tool.inputSchema : {};
    const properties = schema.properties && typeof schema.properties === "object" ? schema.properties : {};
    const kept = Object.fromEntries(Object.entries(properties).filter(([key]) => Object.hasOwn(allowed, key)));
    let required = Array.isArray(schema.required) ? schema.required.filter(key => Object.hasOwn(allowed, key)) : undefined;
    if (tool.name === "get_window_state" && supportsAppLookup) {
      kept.app = { type: "string", description: "App name or bundle id to find and read its window in one call (omit pid/window_id)." };
      kept.window = { type: "string", description: "Case-insensitive title filter used with app." };
      required = [];
    }
    if (supportsSince && Object.hasOwn(LENT_SCREEN_EXTRAS, tool.name) && Object.hasOwn(LENT_SCREEN_EXTRAS[tool.name], "observe_after")) {
      kept.observe_after = { type: "boolean", description: "Also return window changes (since:\"latest\", no screenshot); needs pid and window_id." };
    }
    return {
      ...tool,
      description: stripUnavailableHints(tool.description),
      inputSchema: { ...schema, type: "object", properties: kept, ...(required ? { required } : {}), additionalProperties: false },
    };
  });
}
