import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SETTINGS_PLACES, type SettingsPlace } from "../../shared/settings-places.ts";
import { findPlaces, placePath, placesList } from "./places.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const ARROW = " → ";

describe("places", () => {
  it("name a place by its path, with any restriction on where it appears", () => {
    expect(placePath("keys")).toBe("Settings → AI & models → Other services");
    expect(placePath("language")).toBe("Settings → General → Language");
    expect(placePath("send-key")).toBe("Settings → General → Send messages with");
    expect(placePath("wifi")).toMatch(/\(only in the desktop app, on this computer's own page\)$/);
  });

  it("find a place by the person's words", () => {
    expect(findPlaces("api key")[0]).toBe("Settings → AI & models → Other services");
    expect(findPlaces("pair my phone")[0]).toMatch(/^Settings → Devices & connections/);
    expect(findPlaces("connect gmail")[0]).toMatch(/^the Apps panel/);
    expect(findPlaces("zz")).toEqual([]);
  });

  it("list every place after how Settings opens", () => {
    const lines = placesList().split("\n");
    expect(lines[0]).toMatch(/^Settings opens from/);
    expect(lines).toHaveLength(SETTINGS_PLACES.length + 1);
  });
});

function expandPaths(paths: readonly string[]): string[] {
  return [...new Set(paths.flatMap((path) => {
    if (!path.startsWith(`Settings${ARROW}`)) return [];
    const parts = path.slice(`Settings${ARROW}`.length).replace(/ \(.*\)$/, "").split(ARROW);
    return parts.map((_, index) => parts.slice(0, index + 1).join(ARROW));
  }))].sort((a, b) => b.length - a.length);
}

const REAL = expandPaths((SETTINGS_PLACES as readonly SettingsPlace[]).map(({ path }) => path));
const LEGACY_OUTER_PATHS = expandPaths([
  "Settings → AI → Providers",
  "Settings → AI → Other services",
  "Settings → AI → Routing and extraction",
  "Settings → AI → Images",
  "Settings → Phone & devices → Your other computers",
  "Settings → Phone & devices → Paired",
  "Settings → Desktops & browser → Built-in browser",
  "Settings → Desktops & browser → Desktops",
  "Settings → You and your bots → About you",
  "Settings → You and your bots → Limits",
  "Settings → You and your bots → Skills",
  "Settings → Import & export → Bring things in → From your AI apps",
  "Settings → Import & export → Move to My Cloud",
  "Settings → Spending",
  "Settings → This app → Help",
  "Settings → This app → Your computers",
  "Settings → Plan & billing",
  "Settings → Your account → Organization",
  "Settings → Installations",
]);
const REAL_WITH_LEGACY = [...new Set([...REAL, ...LEGACY_OUTER_PATHS])].sort((a, b) => b.length - a.length);

const OTHER_APP = /(?:System|ChatGPT|Postiz (?:→|under)|Windows|macOS|iOS|Android|phone's|Chrome|Bot|bot's) $/;
const SCANNED = ["server", "shared", "packages/phone-protocol/src", "skills", "electron", "src"];
const SOURCE = /\.(?:ts|tsx|mjs|md)$|(?:^|\/)en\.json$/;
const TEST = /\.(?:test|node-test|dom\.test|e2e\.test)\.[cm]?[jt]sx?$|\/testing\/|\.test\.tsx?$/;
const SEPARATOR = / (?:→|->|›|>) /g;
const STRICT_SETTINGS_OWNED = /^(?:src\/components\/settings\/|src\/beautiful\/|server\/app-settings\/|shared\/settings-places\.ts$)/;

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { if (name !== "node_modules") yield* sources(path); } else if (SOURCE.test(path) && !TEST.test(path)) yield path;
  }
}

function inventedPaths(text: string, allowed: readonly string[] = REAL): string[] {
  const found: string[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*(?:\/\/|\/?\*)/.test(line)) continue;
    for (const match of line.matchAll(/\bSettings (?:→|->|›|>) /g)) {
      if (OTHER_APP.test(line.slice(0, match.index))) continue;
      const rest = line.slice(match.index + match[0].length).replace(SEPARATOR, ARROW);
      if (/^\{\w+\}/.test(rest)) continue;
      const hit = allowed.find((path) => rest.startsWith(path) && !/^[\p{L}\p{N}]/u.test(rest.slice(path.length)));
      if (!hit || rest.slice(hit.length).startsWith(ARROW)) found.push(`Settings → ${rest.slice(0, 60)}`);
    }
  }
  return found;
}

describe("menu paths in our own text", () => {
  it("tell a stale path from a real one", () => {
    expect(inventedPaths('"Add it in Settings → API keys."')).toEqual(["Settings → API keys.\""]);
    expect(inventedPaths('"Sign in again in Settings → AI & models to keep using it."')).toEqual([]);
    expect(inventedPaths('"open Settings → Devices & connections → Your other computers in MausBot"')).toEqual([]);
    expect(inventedPaths('"open Settings → AI & models → API keys"')).toEqual(["Settings → AI & models → API keys\""]);
    expect(inventedPaths('"in System Settings → Privacy & Security"')).toEqual([]);
    expect(inventedPaths("// Settings → Computers, a comment only")).toEqual([]);
    expect(inventedPaths('"turn it on in Settings > MausBot Cloud (Advanced mode)"')).toEqual(["Settings → MausBot Cloud (Advanced mode)\""]);
    expect(inventedPaths('"Settings › Browser & sandbox › Built-in browser"')).toEqual([]);
    expect(inventedPaths('"open Settings → {section} and choose {open}"')).toEqual([]);
    expect(inventedPaths('  "call.live.needsKey": "Add it in Settings → API keys.",')).toEqual(["Settings → API keys.\","]);
  });

  it("name only places Settings has, so a bot never sends the person to a menu that does not exist", () => {
    const invented = SCANNED.flatMap((dir) => [...sources(join(ROOT, dir))].flatMap((path) => {
      const rel = relative(ROOT, path).replaceAll("\\", "/");
      const allowed = STRICT_SETTINGS_OWNED.test(rel) ? REAL : REAL_WITH_LEGACY;
      return inventedPaths(readFileSync(path, "utf8"), allowed).map((found) => `${rel}: ${found}`);
    }));
    expect(invented).toEqual([]);
  });
});
