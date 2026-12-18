import assert from "node:assert/strict";
import test from "node:test";
import { nextReleaseVersion } from "./next-release-version.mjs";

test("starts at 1.0.0 when no >= 1.0.0 semver tags exist", () => {
  assert.equal(nextReleaseVersion({ baseVersion: "1.0.0", existingTags: [] }), "1.0.0");
  assert.equal(
    nextReleaseVersion({
      baseVersion: "1.0.0",
      existingTags: ["release-4d6732759bbd", "v0.1.170", "v0.9.99", "v1.0.0-beta.1"],
    }),
    "1.0.0",
  );
});

test("increments only the patch number z of the highest existing x.y.z release", () => {
  assert.equal(nextReleaseVersion({ baseVersion: "1.0.0", existingTags: ["v1.0.0"] }), "1.0.1");
  assert.equal(
    nextReleaseVersion({
      baseVersion: "1.0.0",
      existingTags: ["release-abc", "v1.0.0", "v1.0.9", "v1.0.2", "v1.0.10"],
    }),
    "1.0.11",
  );
});

test("respects manual major/minor bump in package.json and increments z from there", () => {
  assert.equal(
    nextReleaseVersion({ baseVersion: "1.1.0", existingTags: ["v1.0.11"] }),
    "1.1.0",
  );
  assert.equal(
    nextReleaseVersion({ baseVersion: "1.1.0", existingTags: ["v1.0.11", "v1.1.0"] }),
    "1.1.1",
  );
  assert.equal(
    nextReleaseVersion({ baseVersion: "2.0.0", existingTags: ["v1.1.5"] }),
    "2.0.0",
  );
});
