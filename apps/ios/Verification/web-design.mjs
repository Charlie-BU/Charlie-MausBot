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
const { whiteInkTone, MAUS_COLORS, SHAPES, INKS } =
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

function bubbles(palette) {
  return Object.entries(palette).map(([name, hue]) => {
    const { background, deep } = whiteInkTone(hue);
    return `        "${name}": (${rgba(background)}, ${rgba(deep)}),`;
  }).join("\n");
}
const output = `import SwiftUI

// Generated from the Web design tokens and GlyphAvatar by Verification/web-design.mjs.
enum WebDesign {
    static let shapes = ${JSON.stringify(SHAPES)}
    static let inks = ${JSON.stringify(Object.keys(INKS))}
    static let inkValues: [String: UInt32] = [
${Object.entries(INKS).map(([k,v]) => '        "' + k + '": ' + rgba(v) + ',').join("\n")}
    ]
    static let bubbles: [String: (UInt32, UInt32)] = [
${bubbles(MAUS_COLORS)}
    ]
    static let glyphBubbles: [String: (UInt32, UInt32)] = [
${bubbles(INKS)}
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

const icons = readFileSync(root + "src/components/ProviderIcons.tsx", "utf8");
for (const key of ["Claude", "Codex", "Grok"]) {
  const mark = icons.split("export function " + key + "Mark(")[1].split("</svg>")[0];
  const viewBox = mark.match(/viewBox="([^"]+)"/)[1];
  const paths = Array.from(mark.matchAll(/<path d="([^"]+)"/g), m => '  <path d="' + m[1] + '"/>');
  if (!paths.length || paths.length !== mark.match(/<path/g).length) throw Error("Check " + key + "Mark");
  const folder = new URL("../MausBot/Resources/Images.xcassets/Mark" + key + ".imageset/", import.meta.url);
  const files = {
    "Contents.json": JSON.stringify({
      images: [{ filename: "mark.svg", idiom: "universal" }],
      info: { author: "xcode", version: 1 },
      properties: { "preserves-vector-representation": true, "template-rendering-intent": "template" },
    }, null, 2) + "\n",
    "mark.svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '">\n' + paths.join("\n") + '\n</svg>\n',
  };
  if (process.argv.includes("--write")) mkdirSync(folder, { recursive: true });
  for (const [name, data] of Object.entries(files)) {
    const url = new URL(name, folder);
    if (process.argv.includes("--write")) writeFileSync(url, data);
    else if (readFileSync(url, "utf8") !== data) throw Error("Update " + key + "Mark");
  }
}
