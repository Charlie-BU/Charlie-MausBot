import { describe, expect, it } from "vitest";
import { SKINS, type SkinId } from "@/lib/skins";
import { skinToBuiTheme } from "./theme";

describe("skinToBuiTheme", () => {
  it("maps every dark built-in skin to dark and every light built-in skin to light across all 13 skins", () => {
    expect(SKINS).toHaveLength(13);
    const darkIds = SKINS.filter((skin) => skinToBuiTheme(skin.id) === "dark").map((skin) => skin.id);
    const lightIds = SKINS.filter((skin) => skinToBuiTheme(skin.id) === "light").map((skin) => skin.id);
    expect(darkIds).toEqual(["midnight", "foundry", "graphite", "dusk", "halloween", "diwali", "aurora"]);
    expect(lightIds).toEqual(["atelier", "lagoon", "linen", "daylight", "meadow", "pop"]);
  });

  it("falls back safely to light for unknown skin ids", () => {
    expect(skinToBuiTheme("custom-unknown" as SkinId)).toBe("light");
    expect(skinToBuiTheme("" as SkinId)).toBe("light");
  });
});
