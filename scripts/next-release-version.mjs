import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEMVER_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

function parseVersion(value) {
  const match = SEMVER_TAG.exec(String(value ?? "").trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/**
 * Computes the next release version given a base version (e.g. "1.0.0") and existing release tags.
 * Starts at baseVersion (minimum 1.0.0) when no >= baseVersion release exists yet,
 * otherwise increments only the patch number z of the highest existing x.y.z release.
 */
export function nextReleaseVersion({ baseVersion = "1.0.0", existingTags = [] } = {}) {
  const floor = parseVersion("1.0.0");
  const parsedBase = parseVersion(baseVersion);
  const base = parsedBase && compareVersions(parsedBase, floor) >= 0 ? parsedBase : floor;

  let highest = null;
  for (const tag of existingTags) {
    const parsed = parseVersion(tag);
    if (!parsed || compareVersions(parsed, floor) < 0) continue;
    if (!highest || compareVersions(parsed, highest) > 0) highest = parsed;
  }

  if (!highest || compareVersions(base, highest) > 0) {
    return `${base[0]}.${base[1]}.${base[2]}`;
  }
  return `${highest[0]}.${highest[1]}.${highest[2] + 1}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const baseFlag = process.argv.indexOf("--base");
  const baseVersion = baseFlag >= 0 && process.argv[baseFlag + 1]
    ? process.argv[baseFlag + 1]
    : JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
  const stdin = readFileSync(0, "utf8");
  const existingTags = stdin.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  process.stdout.write(`${nextReleaseVersion({ baseVersion, existingTags })}\n`);
}
