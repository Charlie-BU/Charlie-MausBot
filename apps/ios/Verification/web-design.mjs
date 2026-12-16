import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildSync } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const swift = new URL("../MausBot/Design/WebDesign.swift", import.meta.url);
// The Web white-text algorithm is internal to user-bubble-tone.ts.
const tone = readFileSync(root + "src/lib/user-bubble-tone.ts", "utf8");
const { outputFiles } = buildSync({
  stdin: {
    contents: `${tone}
      export { MAUS_COLORS, whiteInkTone };
      export { SHAPES, INKS } from "../../shared/glyph"`,
    resolveDir: root + "src/lib", loader: "ts",
  },
  bundle: true, write: false, format: "esm", platform: "node",
});
const { whiteInkTone, glyphBubbleTone, MAUS_COLORS, SHAPES, INKS } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const css = readFileSync(root + "src/styles.css", "utf8");
const avatar = readFileSync(root + "src/components/GlyphAvatar.tsx", "utf8");
const paths = Object.fromEntries([...avatar.matchAll(/^  (\w+): "(M[^"]+)"/gm)].map(([, shape, path]) => [shape, path]));
const palette = ["app", "panel", "card", "raised", "composer", "inset", "control", "ink", "ink-secondary",
  "ink-tertiary", "hairline", "accent", "accent-text", "success", "danger", "warning"];

function rgba(hex) {
  if (!/^#(?:[a-f0-9]{6}|[a-f0-9]{8})$/i.test(hex)) throw Error("Unexpected color " + hex);
  return "0x" + hex.slice(1).padEnd(8, "f").toUpperCase();
}

function color(skin, name) {
  const mobile = css.split("@media (max-width: 767.98px) {").slice(1).find(chunk =>
    chunk.includes("--color-frame:") && chunk.includes("--color-app:") && chunk.includes("--radius-menu:"));
  if (!mobile) throw Error("Missing phone theme overrides");
  const phone = mobile.split(':is([data-skin="' + skin + '"]) {')[1]?.split("}")[0];
  const base = css.split('[data-skin="' + skin + '"] {')[1].split("}")[0];
  const read = body => body?.split("--color-" + name + ":")[1]?.split(";")[0].trim();
  return rgba(read(phone) ?? read(base));
}

function shapeBody(name) {
  const path = paths[name];
  if (!path) throw Error("Missing shape " + name);
  if (path === "M50 7a43 43 0 1 1 0 86 43 43 0 1 1 0-86") {
    return "p.addEllipse(in: CGRect(x: 7, y: 7, width: 86, height: 86))";
  }
  const lines = [];
  let x = 0, y = 0;
  const point = (x, y) => ".init(x: " + x + ", y: " + y + ")";
  for (const [, command, values] of path.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const args = (values.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    const [a,b,c,d,e,f,g] = args;
    let [u,v] = args.slice(-2);
    switch (command) {
      case "M": lines.push("p.move(to: " + point(a,b) + ")"); break;
      case "Q": lines.push("p.addQuadCurve(to: " + point(c,d) + ", control: " + point(a,b) + ")"); break;
      case "C": lines.push("p.addCurve(to: " + point(e,f) + ", control1: " + point(a,b) + ", control2: " + point(c,d) + ")"); break;
      case "A": {
        if (c !== 0 || e !== 1 || !((x === f && Math.abs(y-g) === 2*b) || (y === g && Math.abs(x-f) === 2*a))) {
          throw Error("Unsupported arc " + path);
        }
        const start = x === f ? (y < g ? -90 : 90) : (x > f ? 0 : 180);
        lines.push("p.addArc(center: .zero, radius: 1, startAngle: .degrees(" + start + "), endAngle: .degrees(" +
          (start + 180) + "), clockwise: false, transform: CGAffineTransform(translationX: " + (x+f)/2 + ", y: " +
          (y+g)/2 + ").scaledBy(x: " + a + ", y: " + b + "))");
        break;
      }
      case "V": u = x; v = a; lines.push("p.addLine(to: " + point(u,v) + ")"); break;
      case "H": u = a; v = y; lines.push("p.addLine(to: " + point(u,v) + ")"); break;
      case "L": lines.push("p.addLine(to: " + point(u,v) + ")"); break;
      case "Z": lines.push("p.closeSubpath()"); break;
      default: throw Error("Unsupported command " + command);
    }
    x = u; y = v;
  }
  return lines.join("\n            ");
}

function bubbles(palette, toneFor) {
  return Object.entries(palette).map(([name, hue]) => {
    const { background, deep } = toneFor(name, hue);
    return `        "${name}": (${rgba(background)}, ${rgba(deep)}),`;
  }).join("\n");
}
const source = readFileSync(root + "src/components/ProviderIcons.tsx", "utf8");
const drivers = [...source.split("export function ProviderMark(")[1].split("default:")[0].matchAll(/case "(\w+)":/g)]
  .map(match => match[1]);
const { outputFiles: components } = buildSync({
  stdin: {
    contents: 'export { ProviderMark, PresetProviderMark } from "./src/components/ProviderIcons";\n' +
      'export { PROVIDER_ICON_PRESETS } from "./shared/provider-icon";',
    resolveDir: root, loader: "ts",
  },
  bundle: true, write: false, format: "esm", platform: "node", jsx: "automatic",
  alias: { "@": root + "src" }, external: ["react"],
});
const moduleCode = components[0].text.replace(/from "(react(?:\/jsx-runtime)?)"/g, (_, name) =>
  'from "' + import.meta.resolve(name) + '"');
const { ProviderMark, PresetProviderMark, PROVIDER_ICON_PRESETS } =
  await import("data:text/javascript;base64," + Buffer.from(moduleCode).toString("base64"));

function normalizeMark(svg) {
  return svg.replace(/^<svg width="\d+" height="\d+"/, '<svg xmlns="http://www.w3.org/2000/svg"')
    .replace(/ (?:width|height)="1em"| style="[^"]*"|<title>[^<]*<\/title>/g, "")
    .replace(/ class="fill-\[(#[a-f\d]{6})\]"/i, ' fill="$1"')
    .replace(/ (?:class|aria-hidden|preserveAspectRatio)="[^"]*"/g, "")
    .replaceAll("currentColor", "var(--color-ink)")
    // CoreSVG needs separators between compact SVG arc flags and endpoint coordinates.
    .replace(/[Aa][\d., +-]+/g, arcs => arcs.replace(/ 0 ([01])([01])/g, " 0 $1 $2 "))
    .replace(/><\/(path|rect|circle|stop)>/g, "/>")
    .replaceAll("><", ">\n  <").replace("  </svg>", "</svg>\n");
}

function renderMark(component, props) {
  const svg = renderToStaticMarkup(createElement(component, props));
  if (!svg.startsWith("<svg ")) throw Error("Missing Web mark for " + JSON.stringify(props));
  return normalizeMark(svg);
}

const marks = new Map();
const lookup = new Map();
function register(key, svg) {
  const short = key.replace(/Agent$/, "");
  const name = marks.get(svg) ?? short[0].toUpperCase() + short.slice(1);
  marks.set(svg, name);
  for (const alias of [key, short]) lookup.set(alias.toLowerCase(), name);
}
for (const driverKind of drivers) register(driverKind, renderMark(ProviderMark, { driverKind }));
for (const preset of PROVIDER_ICON_PRESETS) register(preset, renderMark(PresetProviderMark, { preset }));
const supplements = JSON.parse(readFileSync(root + "third_party/provider-icons/lobe-ios.json", "utf8"));
for (const [name, svg] of Object.entries(supplements)) {
  if (!lookup.has(name.toLowerCase())) register(name, normalizeMark(svg));
}
if (!lookup.has("omp")) register("Omp", readFileSync(root + "third_party/provider-icons/omp.svg", "utf8"));
if (!drivers.length || new Set(marks.values()).size !== marks.size) throw Error("Check provider mark names");

const originals = [];
for (const [svg, name] of marks) {
  const original = /#[0-9a-f]{3,6}\b|var\(--color-panel\)/i.test(svg);
  if (original) originals.push(name);
  const themed = skin => svg.replace(/var\(--color-(ink|panel)\)/g, (_, role) =>
    original ? "#" + color(skin, role).slice(2, 8) : "#000000");
  const light = themed("daylight"), dark = themed("midnight");
  const images = [{ filename: "mark.svg", idiom: "universal" }];
  const files = { "mark.svg": light };
  if (light !== dark) {
    images.push({ filename: "mark-dark.svg", idiom: "universal", appearances: [{ appearance: "luminosity", value: "dark" }] });
    files["mark-dark.svg"] = dark;
  }
  files["Contents.json"] = JSON.stringify({
    images, info: { author: "xcode", version: 1 },
    properties: { "preserves-vector-representation": true, "template-rendering-intent": original ? "original" : "template" },
  }, null, 2) + "\n";
  const folder = new URL("../MausBot/Resources/Images.xcassets/Mark" + name + ".imageset/", import.meta.url);
  if (process.argv.includes("--write")) mkdirSync(folder, { recursive: true });
  for (const [file, data] of Object.entries(files)) {
    const url = new URL(file, folder);
    if (process.argv.includes("--write")) writeFileSync(url, data);
    else if (readFileSync(url, "utf8") !== data) throw Error("Update " + name + "Mark");
  }
}

const output = `import SwiftUI

// Generated from Web design tokens, provider icons and GlyphAvatar by Verification/web-design.mjs.
enum WebDesign {
    static let providerMarks: [String: String] = [
${[...lookup].sort().map(([key, name]) => '        "' + key + '": "' + name + '",').join("\n")}
    ]
    static let originalMarks: Set<String> = ${JSON.stringify(originals.sort())}

    static let shapes = ${JSON.stringify(SHAPES)}
    static let inks = ${JSON.stringify(Object.keys(INKS))}
    static let inkValues: [String: UInt32] = [
${Object.entries(INKS).map(([k,v]) => '        "' + k + '": ' + rgba(v) + ',').join("\n")}
    ]
    static let bubbles: [String: (UInt32, UInt32)] = [
${bubbles(MAUS_COLORS, (_, hue) => whiteInkTone(hue))}
    ]
    static let darkTextGlyphs: Set<String> = ${JSON.stringify(Object.keys(INKS).filter(key => glyphBubbleTone(key).ink === "#000000"))}
    static let glyphBubbles: [String: (UInt32, UInt32)] = [
${bubbles(INKS, glyphBubbleTone)}
    ]
${palette.map(k => '    static let ' + k.replace(/-(.)/g, (_, c) => c.toUpperCase()) + ' = Color.themed(' + color("daylight",k) + ', ' + color("midnight",k) + ')').join("\n")}

    static func path(_ name: String) -> Path {
        var p = Path()
        switch name {
${SHAPES.map(k => '        case "' + k + '":\n            ' + shapeBody(k)).join("\n")}
        default: return path("blob")
        }
        return p
    }
}
`;
if (process.argv.includes("--write")) writeFileSync(swift, output);
else if (readFileSync(swift,"utf8") !== output) throw Error("Refresh the iOS glyphs and colors with node apps/ios/Verification/web-design.mjs --write");
