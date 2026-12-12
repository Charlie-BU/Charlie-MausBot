import type { MausColor } from "./wire.ts";

export const SHAPES = ["blob", "cloud", "square", "sparkle", "clover", "heart", "flower",
  "teardrop", "tablet", "wedge", "house", "star", "hex"] as const;
export type Shape = typeof SHAPES[number];

export const INKS = {
  black: "#000000", brown: "#a46b36", red: "#ff2d40", orange: "#ff690f",
  amber: "#ff930e", yellow: "#ffd400", green: "#0bc074", teal: "#10b9a6",
  blue: "#208bff", purple: "#905aff", pink: "#ff3399", gray: "#959595",
};
export type Ink = keyof typeof INKS;
export const INK_NAMES = Object.keys(INKS) as Ink[];

export function glyph(shape: Shape, ink: Ink) {
  return `glyph-${shape}-${ink}` as const;
}

export const GLYPHS = SHAPES.flatMap(shape => INK_NAMES.map(ink => glyph(shape, ink)));
const catalog = new Map<string, { shape: Shape; ink: Ink }>();
for (const shape of SHAPES) for (const ink of INK_NAMES) catalog.set(glyph(shape, ink), { shape, ink });

export function parseGlyph(body?: string | null) {
  return catalog.get(body ?? "");
}

const legacy: Record<MausColor, Ink> = {
  green: "green", blue: "blue", red: "red", orange: "amber", purple: "purple", cyan: "teal",
  pink: "pink", yellow: "yellow", teal: "teal", coral: "orange", silver: "gray", chrome: "gray",
};

type Look = { defaultBot?: object; mascotBody?: string | null; color: MausColor };

export function chooseGlyph(bot: Look, others: readonly Pick<Look, "mascotBody">[] = []) {
  const selected = parseGlyph(bot.mascotBody);
  if (selected) return selected;
  if (bot.defaultBot) return { shape: "wedge", ink: "orange" } as const;
  const counts = new Map<Shape, number>();
  for (const other of others) {
    const shape = parseGlyph(other.mascotBody)?.shape;
    if (shape) counts.set(shape, (counts.get(shape) ?? 0) + 1);
  }
  const preferred: Record<string, Shape> = {
    cursor: "wedge", blob: "cloud", circle: "blob", squircle: "square", capsule: "tablet",
    drop: "teardrop", shield: "house", hexagon: "hex", diamond: "sparkle", star: "star",
  };
  const first = Object.hasOwn(preferred, bot.mascotBody ?? "") ? preferred[bot.mascotBody!] : "blob";
  const shape = SHAPES.reduce<Shape>((best, next) =>
    (counts.get(next) ?? 0) < (counts.get(best) ?? 0) ? next : best, first);
  return { shape, ink: legacy[bot.color] ?? "purple" };
}
