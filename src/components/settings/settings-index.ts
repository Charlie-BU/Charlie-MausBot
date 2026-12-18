import {
  Archive,
  Blocks,
  Bot,
  Coins,
  LayoutGrid,
  LockKeyhole,
  Monitor,
  MousePointerClick,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { LocaleKey } from "@/locales";
import type { AppSettingsSection, SettingsPageId } from "@/state/store";

export type { SettingsPageId };
export type SettingsOwner = "place" | "app";

export interface SettingsContext {
  desktop: boolean;
  here: boolean;
  home: boolean;
  cloud: boolean;
  team: boolean;
  client: boolean;
  admin: boolean;
  places: boolean;
  plan: boolean;
  organization: boolean;
  environments: boolean;
  installations: boolean;
}

export interface SettingsPage {
  id: SettingsPageId;
  owner: SettingsOwner;
  labelKey: LocaleKey;
  icon: LucideIcon;
  synonyms: string[];
  when: (ctx: SettingsContext) => boolean;
}

const notClient = (ctx: SettingsContext) => !ctx.client;
const adminPage = (ctx: SettingsContext) => !ctx.client && !(ctx.team && !ctx.admin);

export const SETTINGS_PAGES: readonly SettingsPage[] = [
  {
    id: "overview",
    owner: "place",
    labelKey: "settings.bui.page.overview",
    icon: LayoutGrid,
    synonyms: ["overview", "place", "status", "version", "domain", "address", "summary", "概览", "总览"],
    when: () => true,
  },
  {
    id: "bots",
    owner: "place",
    labelKey: "settings.bui.page.bots",
    icon: Bot,
    when: notClient,
    synonyms: ["all bots", "bots", "about you", "about me", "profile", "new bots", "defaults", "effort", "limits", "rules", "个人", "机器人"],
  },
  {
    id: "skills",
    owner: "place",
    labelKey: "settings.bui.page.skills",
    icon: Blocks,
    when: adminPage,
    synonyms: ["skills", "skill", "library", "skills library", "技能", "技能库", "skills 库"],
  },
  {
    id: "ai",
    owner: "place",
    labelKey: "settings.bui.page.ai",
    icon: Sparkles,
    when: adminPage,
    synonyms: ["ai", "models", "model providers", "providers", "engines", "api keys", "keys", "key", "claude", "codex", "openai", "anthropic", "ollama", "lm studio", "local model", "voice", "images", "cache", "模型"],
  },
  {
    id: "desktops",
    owner: "place",
    labelKey: "settings.bui.page.desktops",
    icon: Monitor,
    when: adminPage,
    synonyms: ["bot desktops", "computer", "desktop", "desktops", "browser", "built-in browser", "proxy", "socks5", "private desktop", "sandbox", "docker", "podman", "container", "vps", "own server", "浏览器", "沙盒"],
  },
  {
    id: "vault",
    owner: "place",
    labelKey: "settings.section.vault",
    icon: LockKeyhole,
    when: notClient,
    synonyms: ["vault", "password", "passwords", "login", "logins", "secrets", "1password", "bitwarden", "2fa", "保险库", "密码"],
  },
  {
    id: "usage",
    owner: "place",
    labelKey: "settings.bui.page.usage",
    icon: Coins,
    when: adminPage,
    synonyms: ["spending", "usage", "cost", "costs", "tokens", "money", "runs", "traces", "export csv", "budget", "用量", "花费"],
  },
  {
    id: "data",
    owner: "place",
    labelKey: "settings.bui.page.data",
    icon: Archive,
    when: adminPage,
    synonyms: ["data", "import", "export", "backup", "backups", "restore", "grok", "grok bot", "grokbot", "move from", "bring", "storage", "attachments", "activity", "audit", "数据", "备份", "导入"],
  },
  {
    id: "people",
    owner: "place",
    labelKey: "settings.bui.page.people",
    icon: Users,
    when: (ctx) => !ctx.client && ctx.admin && (ctx.team || (!ctx.desktop && !ctx.cloud)),
    synonyms: ["people", "members", "invite", "roles", "bot access", "sharing", "team", "人员", "权限"],
  },
  {
    id: "general",
    owner: "app",
    labelKey: "settings.section.general",
    icon: SlidersHorizontal,
    when: () => true,
    synonyms: ["general", "language", "typing", "send", "enter", "notifications", "sounds", "startup", "login", "talk", "away emails", "通用", "语言", "通知"],
  },
  {
    id: "appearance",
    owner: "app",
    labelKey: "settings.section.appearance",
    icon: Palette,
    when: () => true,
    synonyms: ["appearance", "theme", "skin", "looks", "dark mode", "light mode", "font", "chat width", "layout", "threads", "pins", "sidebar", "wallpaper", "外观", "主题"],
  },
  {
    id: "phone",
    owner: "app",
    labelKey: "settings.bui.page.devices",
    icon: Smartphone,
    when: (ctx) => ctx.desktop || !ctx.client,
    synonyms: ["phone", "pair", "pairing", "qr", "code", "iphone", "android", "mobile", "tablet", "device", "devices", "wifi", "wi-fi", "remote", "companion", "tailscale", "connect your phone", "pair a device", "this server", "remote access", "usb", "servers", "your computers", "environments", "设备", "连接", "配对"],
  },
  {
    id: "computer-use",
    owner: "app",
    labelKey: "settings.page.computerUse",
    icon: MousePointerClick,
    when: (ctx) => ctx.desktop && !ctx.client,
    synonyms: ["computer use", "computer control", "permissions", "accessibility", "screen recording", "full disk", "automation", "cursor", "agent cursor", "approval", "screenshot", "lending", "share this computer", "电脑控制", "系统权限", "辅助功能", "录屏", "屏幕录制"],
  },
  {
    id: "app",
    owner: "app",
    labelKey: "settings.bui.page.updates",
    icon: RefreshCw,
    when: () => true,
    synonyms: ["this app", "updates", "update", "version", "help", "about", "diagnostics", "logs", "tour", "shortcuts", "更新", "诊断", "关于"],
  },
];

export const OWNERS: readonly SettingsOwner[] = ["place", "app"];

export const pageById = (id: SettingsPageId): SettingsPage => SETTINGS_PAGES.find((page) => page.id === id)!;

export function visiblePages(ctx: SettingsContext): SettingsPage[] {
  return SETTINGS_PAGES.filter((page) => page.when(ctx));
}

export interface SettingsTarget {
  page: SettingsPageId;
  anchor?: string;
}

export const LEGACY_SETTINGS: Record<Exclude<AppSettingsSection, SettingsPageId>, (ctx: SettingsContext) => SettingsTarget> = {
  transfer: () => ({ page: "data", anchor: "bring-in" }),
  installations: () => ({ page: "overview" }),
  account: (ctx) => (!ctx.client ? { page: "bots", anchor: "about-you" } : { page: "overview" }),
  plan: () => ({ page: "usage" }),
  desktopWorkspaces: (ctx) => (ctx.desktop || !ctx.client ? { page: "phone", anchor: "your-computers" } : { page: "overview" }),
  organization: () => ({ page: "overview" }),
  cloudAccount: () => ({ page: "usage" }),
  experimental: () => ({ page: "bots", anchor: "early" }),
  connections: () => ({ page: "ai", anchor: "ai-keys" }),
  decisionModel: () => ({ page: "ai", anchor: "routing" }),
  imageGeneration: () => ({ page: "ai", anchor: "images" }),
  engines: () => ({ page: "ai", anchor: "providers" }),
  companion: () => ({ page: "phone" }),
  remote: (ctx) => (ctx.client && ctx.desktop ? { page: "phone", anchor: "your-computers" } : { page: "phone" }),
  computer: () => ({ page: "desktops" }),
  logins: () => ({ page: "vault" }),
  botAccess: () => ({ page: "people", anchor: "bot-access" }),
  activity: () => ({ page: "data", anchor: "activity" }),
  backups: () => ({ page: "data", anchor: "take-out" }),
  workspaces: () => ({ page: "overview" }),
  import: () => ({ page: "data", anchor: "bring-in" }),
  updates: (ctx) => (ctx.desktop ? { page: "app", anchor: "updates" } : { page: "overview" }),
};

export const isSettingsPage = (id: string | null | undefined): id is SettingsPageId =>
  SETTINGS_PAGES.some((page) => page.id === id);

export const isLegacySettingsSection = (
  id: string | null | undefined,
): id is Exclude<AppSettingsSection, SettingsPageId> =>
  typeof id === "string" && Object.hasOwn(LEGACY_SETTINGS, id);

export function resolveSettingsTarget(
  requested: AppSettingsSection,
  ctx: SettingsContext,
  anchor?: string,
): SettingsTarget & { missing?: SettingsPageId } {
  const target = isSettingsPage(requested)
    ? { page: requested, ...(anchor ? { anchor } : {}) }
    : LEGACY_SETTINGS[requested](ctx);
  if (pageById(target.page).when(ctx)) return target;
  return { page: "overview", missing: target.page };
}

export const fullContext = (over: Partial<SettingsContext> = {}): SettingsContext => ({
  desktop: true,
  here: true,
  home: true,
  cloud: false,
  team: false,
  client: false,
  admin: true,
  places: false,
  plan: false,
  organization: false,
  environments: true,
  installations: false,
  ...over,
});

export interface SettingsIndexEntry {
  id: string;
  page: SettingsPageId;
  anchor?: string;
  labelKey: LocaleKey;
  macLabelKey?: LocaleKey;
  sectionKey?: LocaleKey;
  synonyms?: string[];
  topFor?: string[];
  when?: (ctx: SettingsContext) => boolean;
  jump?: "apps" | "automations" | "shortcuts" | "bot";
}

const desk = (ctx: SettingsContext) => ctx.desktop && !ctx.client;
const hereOnly = (ctx: SettingsContext) => ctx.here && !ctx.client;
const browserAdmin = (ctx: SettingsContext) => !ctx.desktop && ctx.admin;

export const SETTINGS_INDEX: readonly SettingsIndexEntry[] = [
  {
    id: "pair",
    page: "phone",
    anchor: "pair",
    labelKey: "phone.pair.button",
    sectionKey: "phone.pair.section",
    when: notClient,
    topFor: ["phone", "pair", "pairing", "qr", "iphone", "android", "this server", "pair a device", "connect your phone"],
    synonyms: ["code", "mobile", "tablet", "companion", "get the phone app"],
  },
  { id: "paired", page: "phone", anchor: "paired", labelKey: "devices.paired", when: notClient, synonyms: ["devices", "remove", "revoke", "pair again"] },
  { id: "wifi", page: "phone", anchor: "reach", labelKey: "devices.route.wifi", sectionKey: "phone.reach.title", when: hereOnly, synonyms: ["wifi", "wi-fi", "lan", "local network"] },
  { id: "keep-awake", page: "phone", anchor: "reach", labelKey: "remote.keepAwake", sectionKey: "phone.reach.title", when: hereOnly, synonyms: ["sleep", "awake", "overnight", "scheduled"] },
  { id: "wake-automations", page: "phone", labelKey: "settings.search.wakeAutomations", jump: "automations", when: hereOnly, topFor: ["sleep", "overnight", "scheduled"], synonyms: ["awake"] },
  {
    id: "always-on",
    page: "phone",
    anchor: "always-on",
    labelKey: "alwaysOn.title",
    macLabelKey: "alwaysOn.titleMac",
    sectionKey: "alwaysOn.section",
    when: hereOnly,
    topFor: ["always on", "always-on", "home server", "spare computer", "mac mini"],
    synonyms: ["mini", "server at home", "run all day", "24/7", "open at login", "awake"],
  },
  {
    id: "add-always-on",
    page: "phone",
    anchor: "always-on",
    labelKey: "alwaysOn.add.title",
    sectionKey: "alwaysOn.section",
    when: hereOnly,
    topFor: ["add a mac mini", "add mac mini", "add a computer", "add always-on computer"],
    synonyms: ["mac mini", "mini", "home server", "spare computer", "move my bots"],
  },
  {
    id: "other-computers",
    page: "phone",
    anchor: "computers",
    labelKey: "devices.computers.title",
    when: hereOnly,
    topFor: ["tailscale", "other computers", "another computer", "other computer", "my other computer"],
    synonyms: ["computer", "computers", "laptop", "desktop", "mac", "pc", "share", "tailnet", "connect to a server"],
  },
  { id: "tailscale", page: "phone", anchor: "reach", labelKey: "devices.moreWays", sectionKey: "phone.reach.title", when: hereOnly, synonyms: ["tailscale", "https", "tailnet"] },
  { id: "usb-phone", page: "phone", anchor: "usb-phone", labelKey: "settings.experimental.usbPhoneTakeover", when: hereOnly, synonyms: ["usb", "adb", "cable", "plugged phone"] },
  { id: "your-computers", page: "phone", anchor: "your-computers", labelKey: "settings.bui.devices.servers", when: (ctx) => ctx.desktop, synonyms: ["servers", "connect to a server", "environments", "switch", "your computers"] },
  { id: "domain", page: "overview", anchor: "address", labelKey: "settings.overview.address", when: (ctx) => !ctx.here && !ctx.client && !ctx.cloud, synonyms: ["domain", "dns", "https", "custom domain"] },
  { id: "sidebar-color", page: "appearance", anchor: "sidebar", labelKey: "placeLook.sidebarColor", sectionKey: "settings.bui.appearance.placeSidebar", synonyms: ["color", "colour", "tint", "sidebar color"] },
  { id: "sidebar-picture", page: "appearance", anchor: "sidebar", labelKey: "placeLook.sidebarPicture", sectionKey: "settings.bui.appearance.placeSidebar", topFor: ["wallpaper", "background", "sidebar image"], synonyms: ["picture", "banner", "image"] },
  { id: "show-helper", page: "appearance", anchor: "sidebar", labelKey: "settings.search.showHelper", sectionKey: "settings.bui.appearance.placeSidebar", when: notClient, synonyms: ["helper", "starter", "default bot", "maus"] },
  {
    id: "providers",
    page: "ai",
    anchor: "providers",
    labelKey: "settings.ai.providers",
    topFor: ["ollama", "lm studio", "local model", "model providers"],
    synonyms: ["models", "engines", "claude", "codex", "sign in", "subscription", "cli", "kimi", "cursor", "hidden providers", "unhide"],
  },
  {
    id: "keys",
    page: "ai",
    anchor: "ai-keys",
    labelKey: "settings.ai.otherServices",
    topFor: ["api keys", "api key"],
    synonyms: ["keys", "key", "openai", "anthropic", "xai", "openrouter", "router", "base url", "mistral", "groq", "cerebras", "deepseek", "opencode", "composio", "elevenlabs"],
  },
  { id: "backup-model", page: "ai", anchor: "backup-model", labelKey: "settings.recovery.title", sectionKey: "settings.bui.ai.strategy", synonyms: ["backup model", "fallback", "recovery"] },
  { id: "cache-warm", page: "ai", anchor: "cache-warm", labelKey: "settings.keepWarm.title", sectionKey: "settings.bui.ai.strategy", synonyms: ["keep warm", "prompt cache", "anthropic cache"] },
  { id: "routing", page: "ai", anchor: "routing", labelKey: "settings.ai.routing", sectionKey: "settings.bui.ai.strategy", synonyms: ["decision and extraction", "decision", "extraction", "routing", "who answers", "jev", "typesafe", "cloudflare", "workers ai"] },
  { id: "images", page: "ai", anchor: "images", labelKey: "settings.ai.images", synonyms: ["image generation", "images", "generate", "picture"] },
  { id: "voice-ai", page: "ai", anchor: "voice", labelKey: "settings.bui.ai.voice", synonyms: ["voice", "tts", "elevenlabs", "live calls", "speech"] },
  { id: "about-you", page: "bots", anchor: "about-you", labelKey: "settings.bots.aboutYou", topFor: ["name", "my name", "photo", "avatar", "picture", "profile", "profile picture", "about me"], synonyms: ["rules", "rules for every bot"] },
  { id: "new-bots", page: "bots", anchor: "new-bots", labelKey: "settings.bots.newBots", synonyms: ["defaults", "effort", "reasoning", "preset", "share as preset"] },
  { id: "limits", page: "bots", anchor: "limits", labelKey: "settings.simple.more.limits", synonyms: ["group turns", "timeout", "tool time limit", "parallel threads", "concurrency"] },
  { id: "parallel", page: "bots", anchor: "parallel", labelKey: "settings.threads.title", sectionKey: "settings.simple.more.limits", synonyms: ["parallel", "threads", "concurrency"] },
  { id: "group-turns", page: "bots", anchor: "group-turns", labelKey: "settings.roomTurns.title", sectionKey: "settings.simple.more.limits", synonyms: ["group", "turns"] },
  { id: "skills", page: "skills", labelKey: "settings.bui.page.skills", when: (ctx) => ctx.admin, synonyms: ["skills", "library", "技能库"] },
  { id: "early", page: "bots", anchor: "early", labelKey: "settings.bots.early", synonyms: ["experimental", "early", "preview", "write their own skills"] },
  { id: "all-bots", page: "bots", labelKey: "settings.bui.page.bots", topFor: ["all bots"] },
  { id: "browser", page: "desktops", anchor: "browser", labelKey: "settings.experimental.browser", synonyms: ["browser", "profiles", "browser profiles", "open sites", "new browser"] },
  { id: "desktop-kinds", page: "desktops", anchor: "desktops", labelKey: "settings.bui.desktops.sandboxes", topFor: ["private desktop", "sandbox", "docker", "podman", "container", "vps", "own server"], synonyms: ["desktop", "vm"] },
  { id: "saved-steps", page: "desktops", anchor: "automation", labelKey: "settings.savedSteps.title", synonyms: ["repeat", "saved steps", "without ai"] },
  { id: "vault", page: "vault", labelKey: "settings.section.vault", topFor: ["password", "passwords", "login", "logins"], synonyms: ["secrets", "1password", "2fa", "totp"] },
  { id: "spending", page: "usage", labelKey: "settings.bui.page.usage", topFor: ["spending", "cost", "costs", "tokens", "money"], synonyms: ["usage", "traces", "budget"] },
  { id: "grok-move", page: "data", anchor: "grok-move", labelKey: "settings.bui.grok.title", sectionKey: "settings.bui.data.import", topFor: ["grok", "grok bot", "grokbot", "move from"], synonyms: ["import", "bring", "another app"] },
  { id: "ai-apps", page: "data", anchor: "bring-in", labelKey: "settings.import.appsTitle", sectionKey: "settings.bui.data.import", synonyms: ["import", "bring", "skills", "mcp", "claude code", "codex", "cursor", "gemini"] },
  { id: "backup-import", page: "data", anchor: "bring-in", labelKey: "backup.import", sectionKey: "settings.bui.data.import", topFor: ["restore"], synonyms: ["import", "bring", "backup", "backups", "bring back"] },
  { id: "bring-in", page: "data", anchor: "bring-in", labelKey: "settings.bui.data.import", synonyms: ["import", "move from", "bring"] },
  { id: "backup-export", page: "data", anchor: "take-out", labelKey: "backup.export", sectionKey: "settings.bui.data.backup", topFor: ["backup", "backups", "export"], synonyms: ["full backup", "download"] },
  { id: "take-out", page: "data", anchor: "take-out", labelKey: "settings.bui.data.backup", synonyms: ["export", "backup"] },
  { id: "storage", page: "data", anchor: "storage", labelKey: "settings.data.storage", synonyms: ["attachments", "clear attachments", "event log", "cleanup", "retention"] },
  { id: "activity", page: "data", anchor: "activity", labelKey: "settings.section.activity", when: browserAdmin, topFor: ["activity", "audit", "audit log"], synonyms: ["history", "who did what"] },
  { id: "members", page: "people", anchor: "members", labelKey: "settings.people.members", synonyms: ["invite", "roles", "admins"] },
  { id: "bot-access", page: "people", anchor: "bot-access", labelKey: "settings.section.botAccess", synonyms: ["who can", "share", "permissions"] },
  { id: "updates", page: "app", anchor: "updates", labelKey: "settings.updates.title", when: desk, synonyms: ["update", "version", "check for updates", "release"] },
  { id: "diagnostics", page: "app", anchor: "diagnostics", labelKey: "settings.app.diagnostics", when: desk, topFor: ["diagnostics", "logs"], synonyms: ["export logs", "debug"] },
  { id: "help", page: "app", anchor: "about", labelKey: "settings.app.about", synonyms: ["help", "help center", "feedback", "tour", "welcome tour", "github", "license", "about"] },
  { id: "language", page: "general", anchor: "typing", labelKey: "settings.language.title", synonyms: ["language", "translate"] },
  { id: "send-key", page: "general", anchor: "typing", labelKey: "settings.sendKey.title", synonyms: ["enter", "return", "shift+enter", "new line", "keyboard"] },
  { id: "talk", page: "general", anchor: "typing", labelKey: "settings.search.talk", when: desk, topFor: ["voice", "microphone", "mic", "dictation", "talk"] },
  { id: "notifications", page: "general", anchor: "notifications", labelKey: "notifications.title", topFor: ["notifications", "notify", "alerts", "sounds"], synonyms: ["mute", "silent", "chime", "feed"] },
  { id: "away-emails", page: "general", anchor: "notifications", labelKey: "settings.profile.awayEmails", sectionKey: "notifications.title", when: notClient, synonyms: ["away", "emails", "email me"] },
  { id: "startup", page: "general", anchor: "startup", labelKey: "settings.general.startup", when: desk, synonyms: ["open at login", "startup", "launch"] },
  { id: "cu-permissions", page: "computer-use", anchor: "permissions", labelKey: "computerUse.permissions.title", when: desk, topFor: ["system permissions", "computer use permissions", "系统权限"], synonyms: ["permissions", "tcc", "privacy", "system settings", "mac permissions"] },
  { id: "cu-accessibility", page: "computer-use", anchor: "accessibility", labelKey: "computerUse.perm.accessibility.title", sectionKey: "computerUse.permissions.title", when: desk, topFor: ["accessibility", "辅助功能"], synonyms: ["mouse", "keyboard", "control"] },
  { id: "cu-screen-recording", page: "computer-use", anchor: "screen-recording", labelKey: "computerUse.perm.screen.title", sectionKey: "computerUse.permissions.title", when: desk, topFor: ["screen recording", "screen capture", "录屏", "屏幕录制"], synonyms: ["screenshot permission", "capture"] },
  { id: "cu-full-disk", page: "computer-use", anchor: "full-disk", labelKey: "computerUse.perm.fullDisk.title", sectionKey: "computerUse.permissions.title", when: desk, topFor: ["full disk", "full disk access", "完全磁盘访问"], synonyms: ["disk", "fda", "protected folders"] },
  { id: "cu-automation", page: "computer-use", anchor: "automation", labelKey: "computerUse.perm.automation.title", sectionKey: "computerUse.permissions.title", when: desk, synonyms: ["apple events", "applescript", "自动化"] },
  { id: "cu-microphone", page: "computer-use", anchor: "microphone", labelKey: "computerUse.perm.microphone.title", sectionKey: "computerUse.permissions.title", when: desk, synonyms: ["mic permission", "audio permission", "麦克风权限"] },
  { id: "cu-driver", page: "computer-use", anchor: "driver", labelKey: "computerUse.driver.title", when: desk, synonyms: ["cua-driver", "helper", "restart driver", "驱动"] },
  { id: "cu-cursor", page: "computer-use", anchor: "cursor", labelKey: "computerUse.cursor.title", when: desk, topFor: ["agent cursor", "glide speed", "光标"], synonyms: ["cursor", "pointer", "speed", "glide"] },
  { id: "cu-approval", page: "computer-use", anchor: "approval", labelKey: "computerUse.approval.title", when: desk, synonyms: ["confirm foreground", "ask every", "background auto", "审批", "前台操作需确认"] },
  { id: "cu-away", page: "computer-use", anchor: "away", labelKey: "computerUse.approval.awayTitle", sectionKey: "computerUse.approval.title", when: desk, synonyms: ["idle", "away", "away threshold", "离开"] },
  { id: "cu-screenshot", page: "computer-use", anchor: "screenshot", labelKey: "computerUse.screenshot.title", when: desk, synonyms: ["png", "jpeg", "jpeg quality", "screenshot format", "截图"] },
  { id: "cu-observe-after", page: "computer-use", anchor: "observe-after", labelKey: "computerUse.screenshot.observeAfterTitle", sectionKey: "computerUse.screenshot.title", when: desk, synonyms: ["observe_after", "diff", "回读"] },
  { id: "cu-lend", page: "computer-use", anchor: "lend", labelKey: "computerUse.lend.title", when: desk, topFor: ["share this computer", "shared folders", "共享这台电脑"], synonyms: ["lending", "computer access", "terminal", "借出"] },
  { id: "cu-lend-activity", page: "computer-use", anchor: "lend", labelKey: "lending.activity.title", sectionKey: "computerUse.lend.title", when: desk, synonyms: ["lending activity", "computer activity", "活动记录"] },
  { id: "light-dark", page: "appearance", anchor: "look", labelKey: "settings.theme.lightOrDark", topFor: ["dark mode", "night mode", "light mode"], synonyms: ["dark", "light", "system"] },
  { id: "theme", page: "appearance", anchor: "look", labelKey: "settings.theme.title", synonyms: ["skin", "looks", "themes", "custom theme", "css"] },
  { id: "bubbles", page: "appearance", anchor: "look", labelKey: "settings.userBubbles.simpleTitle", synonyms: ["message color", "my messages", "bubbles"] },
  { id: "tool-calls", page: "appearance", anchor: "chat", labelKey: "settings.appearance.chat", synonyms: ["tool calls", "this run", "chat width", "font", "typeface"] },
  { id: "layout", page: "appearance", anchor: "appearance", labelKey: "settings.appearance.layout", synonyms: ["show your computers", "rail", "window frame", "title bar", "threads", "tools layout", "pinned", "circles", "universal pins", "pinned panels"] },
  { id: "apps", page: "overview", labelKey: "settings.search.apps", jump: "apps", synonyms: ["apps", "gmail", "slack", "calendar", "notion", "connect app", "integrations"] },
  { id: "bot-settings", page: "overview", labelKey: "settings.search.bot", jump: "bot", synonyms: ["approvals", "safety", "routines", "memory", "bot's notifications"] },
  { id: "shortcuts", page: "app", labelKey: "sidebar.menu.shortcuts", jump: "shortcuts", synonyms: ["keyboard shortcuts", "hotkeys", "cheat sheet"] },
];

export interface SearchHit {
  entry: SettingsIndexEntry;
  elsewhere: boolean;
  score: number;
}

const PAGE_TOP: Partial<Record<SettingsPageId, readonly string[]>> = {
  phone: ["phone", "phones", "pair", "pairing", "qr", "phone pairing", "mobile"],
};

const LOCAL_ONLY_WORDS = ["wifi", "wi-fi", "lan", "local network", "tailscale"];

const norm = (text: string) => text.toLocaleLowerCase().replace(/\s+/g, " ").trim();

function score(query: string, label: string, words: readonly string[], topFor: readonly string[]): number {
  if (topFor.includes(query)) return 100;
  const title = norm(label);
  if (title === query) return 90;
  if (title.startsWith(query)) return 80;
  if (title.split(/[\s,·&/]+/).some((word) => word.startsWith(query))) return 70;
  if (query.split(" ").every((part) => title.includes(part))) return 60;
  if (words.some((word) => word === query)) return 50;
  if (words.some((word) => word.startsWith(query) || (query.length > 3 && word.includes(query)))) return 40;
  return 0;
}

export function searchSettings(
  rawQuery: string,
  ctx: SettingsContext,
  label: (entry: SettingsIndexEntry) => string,
  pageLabel: (page: SettingsPage) => string,
): SearchHit[] {
  const query = norm(rawQuery);
  if (!query) return [];
  const hits: SearchHit[] = [];
  for (const page of visiblePages(ctx)) {
    if (page.id === "phone" && !ctx.here && LOCAL_ONLY_WORDS.includes(query)) continue;
    const top = PAGE_TOP[page.id] ?? [];
    const value = top.includes(query) ? 101 : score(query, pageLabel(page), page.synonyms, []) - 1;
    if (value > 0) {
      hits.push({
        entry: { id: `page:${page.id}`, page: page.id, labelKey: page.labelKey },
        elsewhere: false,
        score: value,
      });
    }
  }
  for (const entry of SETTINGS_INDEX) {
    const value = score(query, label(entry), entry.synonyms ?? [], entry.topFor ?? []);
    if (!value) continue;
    const pageHere = pageById(entry.page).when(ctx);
    const here = pageHere && (entry.when?.(ctx) ?? true);
    if (here) hits.push({ entry, elsewhere: false, score: value });
    else if (ctx.places && ctx.desktop && entry.when === hereOnly && !ctx.here) {
      hits.push({ entry, elsewhere: true, score: value });
    }
  }
  const seen = new Set<string>();
  return hits
    .sort((a, b) => Number(a.elsewhere) - Number(b.elsewhere) || b.score - a.score)
    .filter((hit) => {
      const key = `${hit.elsewhere}:${hit.entry.page}:${hit.entry.anchor ?? ""}:${hit.entry.labelKey}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
